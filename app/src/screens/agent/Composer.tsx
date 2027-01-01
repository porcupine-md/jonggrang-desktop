// The queued chip and the composer (v4-SPEC §3.1, §3.2; design/v5-GAPS.md
// §1.4, §1.5, §11). Enter sends, or queues while the recipient is busy (the
// store holds one chip per agent); Shift+Enter is a newline; Cmd/Ctrl+Enter
// types the text straight into the terminal. The toolbar: the recipient chip
// (choose the agent the message goes to; `@agent ` at the start of the text
// switches it too), `@` (file mention) and attach (the project's files: the
// operator has no upload), the model picker (`/model <id>` typed into the
// pane), the autonomy picker (the Claude Code footer's mode; shift+tab until it
// matches), the context meter ("124k / 200k"), Stop and the round send button.
// A send to another agent leaves the view where it is and shows "Sent to X ·
// View". `mini` is the split's one-line composer. ⌘L (shell/menu.ts
// composerFocusRequest) focuses the input.
import { cleanup, computed, effect, type InputRef, type JSX, keymap, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { clearDelivered, DELIVERED_MAX_MS, deliveredTo, type DeliveredPrompt, draftKey, draftOf, markDelivered, pickedUp, type QueuedPrompt, setDraft, type Store } from "../../store";
import { ActionButton, errorText, Icon, IconButton, Label, Menu, type MenuEntry } from "../../ui";
import { composerFocusRequest, shortcutLabel } from "../../shell/menu";
import { friendlyModel, insertMention, kTokens, mentionQuery, mentionsOf, modelBudget, modelMatches, modelSwitchOf, SLASH_COMMANDS, slashQuery } from "./model";
import { holdWording, isNotReadyError, leadingAgent, notReadyReason, RecipientChip, RecipientMenu, recipientsOf, type RecipientOption, sendOrHold, type SendOutcome } from "./Recipient";

export interface QueuedChipProps {
  agent: string;
  queued: QueuedPrompt;
  canAct: boolean;
  /** Why the agent cannot take it now ("trust prompt open"): the chip reads "sends when X is
   * ready (…)" instead of "sends when X is free" (v6 F1). */
  reason?: string | null;
  /** "Open X" after the reason: opens the agent to answer what holds it. */
  onOpen?: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onSendNow: () => void;
}

export function QueuedChip(props: QueuedChipProps) {
  return (
    <View class="gap-1">
      <View testID="queued-chip" class="h-9 flex-row items-center gap-2 rounded-lg border border-hairline bg-surface px-3">
        <Text class="rounded-[4px] bg-primary/20 px-1.5 text-[11px] leading-[16px] text-tone-blue">Queued</Text>
        <Label testID="queued-text" class="flex-1" tone="text" truncate>{`“${props.queued.text}”`}</Label>
        <Label testID="queued-when" size="sm" tone="faint">
          {`${props.reason ? holdWording(props.agent, props.reason) : `sends when ${props.agent} is free`}${props.queued.volatile ? " · lost if the app quits" : ""}`}
        </Label>
        <If when={props.reason && props.onOpen}>
          <BaseButton testID="queued-open" accessibilityLabel={`Open ${props.agent}`} onPress={() => props.onOpen!()} class="rounded-md px-1 hover:bg-raised">
            <Text class="text-[12px] leading-[16px] font-medium text-tone-blue">{`Open ${props.agent}`}</Text>
          </BaseButton>
        </If>
        <If when={props.canAct}>
          <Tipped text="Edit">
            <IconButton testID="queued-edit" icon="pencil" label="Edit" tone="muted" size="sm" onPress={props.onEdit} />
          </Tipped>
          <Tipped text="Remove">
            <IconButton testID="queued-remove" icon="close" label="Remove" tone="muted" size="sm" onPress={props.onRemove} />
          </Tipped>
          <ActionButton testID="queued-send" label="Send now" kind="neutral" size="sm" onPress={props.onSendNow} />
        </If>
      </View>
      {/* A failed send is never silent: the reason under the chip, the text still queued. */}
      <If when={props.queued.error}>
        <Label testID="queued-error" size="sm" tone="red">{`✖ Not sent: ${props.queued.error ?? ""}`}</Label>
      </If>
    </View>
  );
}

export interface DeliveredChipProps {
  delivered: DeliveredPrompt;
  onDismiss: () => void;
}

/** v6 F11: the host handed the prompt to a busy agent; it runs after the agent's current turn.
 * It stays until the agent picks it up (its transcript shows the turn). */
export function DeliveredChip(props: DeliveredChipProps) {
  return (
    <View testID="delivered-chip" class="h-9 flex-row items-center gap-2 rounded-lg border border-hairline bg-surface px-3">
      <Text class="rounded-[4px] bg-tone-green/20 px-1.5 text-[11px] leading-[16px] text-tone-green">Delivered</Text>
      <Label testID="delivered-text" class="flex-1" tone="text" truncate>{`“${props.delivered.text}”`}</Label>
      <Label testID="delivered-when" size="sm" tone="faint">runs after the current turn</Label>
      <Tipped text="Hide">
        <IconButton testID="delivered-dismiss" icon="close" label="Hide" tone="muted" size="sm" onPress={props.onDismiss} />
      </Tipped>
    </View>
  );
}

export interface QueueSlotProps {
  store: Store;
  agent: string;
  canAct: boolean;
  /** The chip's Edit: the text goes back into the composer. */
  onEdit: (text: string) => void;
  /** "Open <agent>" next to a not-ready reason. */
  onOpen?: (agent: string) => void;
}

/**
 * The agent's outgoing message above the composer: the queued chip while it waits, then the
 * delivered chip (F11) from the moment the host hands it over until the agent starts it. A
 * host-held prompt that leaves the host's queue without the user removing it was delivered.
 */
export function QueueSlot(props: QueueSlotProps) {
  const s = props.store;
  const project = () => s.currentProject() ?? null;
  const queued = () => s.queue()[props.agent] ?? null;
  const delivered = () => (queued() ? null : deliveredTo(project(), props.agent));
  const view = () => s.agentView(props.agent);
  const reason = () => {
    if (view()?.busy) return null;
    return notReadyReason(view()) ?? (isNotReadyError(queued()?.error ?? null) ? "the host says it is not ready" : null);
  };

  let prev: QueuedPrompt | null = untracked(queued);
  let prevAgent = untracked(() => props.agent);
  let userRemoved = false;
  effect(() => {
    const a = props.agent;
    const q = queued();
    if (a !== prevAgent) {
      prevAgent = a;
      prev = q;
      userRemoved = false;
      return;
    }
    const was = prev;
    prev = q;
    if (was && !q && was.hostId != null && !userRemoved) untracked(() => markDelivered(project(), a, was.text));
    if (!q) userRemoved = false;
  });
  // While a delivered chip shows: read the agent's transcript, clear the chip once the turn shows.
  effect(() => {
    const d = delivered();
    if (!d) return;
    return untracked(() => s.watchTranscript(d.agent));
  });
  effect(() => {
    const d = delivered();
    if (!d) return;
    const turns = s
      .transcript(d.agent)
      .slice(-20)
      .flatMap((i) => (i.type === "user" ? [i.text] : []));
    if (pickedUp(d.text, turns)) return void untracked(() => clearDelivered(project(), d.agent));
    const left = d.at + DELIVERED_MAX_MS - Date.now();
    const timer = setTimeout(() => clearDelivered(untracked(project), d.agent), Math.max(0, left));
    return () => clearTimeout(timer);
  });

  return (
    <View testID="queue-slot">
      <If when={queued()}>
        <QueuedChip
          agent={props.agent}
          queued={queued()!}
          canAct={props.canAct}
          reason={reason()}
          onOpen={props.onOpen ? () => props.onOpen!(props.agent) : undefined}
          onEdit={() => {
            const q = queued();
            if (!q) return;
            userRemoved = true;
            props.onEdit(q.text);
            void s.removeQueued(props.agent).catch(() => undefined);
          }}
          onRemove={() => {
            userRemoved = true;
            void s.removeQueued(props.agent).catch(() => undefined);
          }}
          onSendNow={() => void s.sendQueuedNow(props.agent).catch(() => undefined)}
        />
      </If>
      <If when={delivered()}>
        <DeliveredChip delivered={delivered()!} onDismiss={() => clearDelivered(project(), props.agent)} />
      </If>
    </View>
  );
}

// ------------------------------------------------------------------ pure helpers

/** The meter: fill 0..1, the label ("124k / 200k", "124k", "53%"), a tooltip past 100 %. */
export function composerMeter(
  used: number | null | undefined,
  tokens: number | null | undefined,
  budget: number | null | undefined,
): { fill: number; label: string; tip: string | null } | null {
  const t = typeof tokens === "number" && tokens >= 0 ? tokens : null;
  const u = typeof used === "number" && Number.isFinite(used) && used >= 0 ? used : null;
  // The budget: the host's, else derived from tokens / used.
  const b = typeof budget === "number" && budget > 0 ? budget : t != null && u != null && u > 0 ? Math.round(t / u) : null;
  if (t != null && b != null) {
    const ratio = t / b;
    const label = `${kTokens(t)} / ${kTokens(b)}`;
    return { fill: Math.min(1, ratio), label, tip: ratio > 1 ? `host reports ${label}: past its budget` : null };
  }
  if (t != null) return { fill: 0, label: kTokens(t), tip: null };
  if (u != null) return { fill: Math.min(1, u), label: u > 1 ? "100%+" : `${Math.round(u * 100)}%`, tip: u > 1 ? `host reports ${Math.round(u * 100)}% of its budget` : null };
  return null;
}

/** Claude Code's permission modes, in its shift+tab cycle order. */
export type Autonomy = "ask" | "edits" | "plan" | "bypass";
export const AUTONOMY_LABEL: Record<Autonomy, string> = {
  ask: "Ask before commands",
  edits: "Auto-accept edits",
  plan: "Plan mode",
  bypass: "Bypass permissions",
};

/** The mode a Claude Code screen's footer shows (the last lines), or null when it shows no footer. */
export function autonomyOf(screen: string | null | undefined): Autonomy | null {
  if (!screen) return null;
  const tail = screen.trimEnd().split("\n").slice(-6).join("\n");
  if (/bypass permissions on/i.test(tail)) return "bypass";
  if (/accept edits on/i.test(tail)) return "edits";
  if (/plan mode on/i.test(tail)) return "plan";
  if (/\? for shortcuts|shift\+tab to cycle/i.test(tail)) return "ask";
  return null;
}

/** A 0.52 host's `permission_mode` (Claude Code's names) as the picker's mode; null when unknown. */
export function autonomyOfMode(mode: string | null | undefined): Autonomy | null {
  switch (mode) {
    case "default":
      return "ask";
    case "acceptEdits":
      return "edits";
    case "plan":
      return "plan";
    case "bypassPermissions":
      return "bypass";
    default:
      return null;
  }
}

/** The models the harness's `/model` takes (Claude Code's aliases); none: no menu. */
export const HARNESS_MODELS: Record<string, string[]> = {
  claude: ["opus", "sonnet", "haiku"],
};

/** How long a picked model shows before the transcript must confirm it (then it reverts). */
export const MODEL_CONFIRM_MS = 20000;

/** After a send to another agent: the toast line. */
export interface SentNote {
  agent: string;
  how: SendOutcome;
  /** Held: why the agent cannot take it now ("trust prompt open"). */
  reason?: string | null;
}

/** The note's line for a send outcome. */
export function sentNoteText(n: SentNote): string {
  if (n.how === "held") return `Queued · ${holdWording(n.agent, n.reason ?? null)}`;
  if (n.how === "delivered") return `Delivered to ${n.agent} · runs after the current turn`;
  if (n.how === "queued") return `Queued for ${n.agent}`;
  return `Sent to ${n.agent}`;
}

// ------------------------------------------------------------------ Composer

export interface ComposerProps {
  /** The agent of the view (the default recipient). */
  agent: string;
  harness: string;
  /** The view's agent is busy: Stop shows, Enter queues. */
  busy: boolean;
  /** The view's agent was stopped and the interrupt has not shown yet: Stop reads "Stopping…".
   * Without it, the store's view of the recipient says. */
  stopping?: boolean;
  /** The view's agent asked a plain question: the placeholder reads "Reply to <agent>…" and Enter
   * sends at once (the store answers it, never queues it). */
  replyTo?: string | null;
  /** The Terminal tab: the placeholder names ⌘⏎. */
  terminal?: boolean;
  /** A split pane's one-line composer. */
  mini?: boolean;
  model?: string | null;
  /** 0..1 of the context window. */
  contextUsed?: number | null;
  /** Tokens in the context window (team_status `context_tokens`). */
  tokens?: number | null;
  /** The budget that counts as 100 % (`context_budget`); without it, derived from tokens / used. */
  budget?: number | null;
  /** A draft to edit (the queued chip's Edit). */
  draft?: () => string | null;
  onDraftTaken?: () => void;
  /** Sends to the view's agent. */
  send: (text: string) => Promise<"sent" | "queued">;
  typeToTerminal: (text: string) => Promise<void>;
  stop: () => void;
  /** Files under a directory for the `@` picker. */
  files?: (dir: string) => Promise<string[]>;
  /** The store: turns on the recipient menu (live agents), sends to other agents, the
   * autonomy picker (the pane's footer) and the recipient's meter. Without it the chip
   * only names `agent`. */
  store?: Store;
  /** The first recipient (default `agent`): "lead" for the Board's ⌘L dock. */
  recipient?: string;
  /** "to" before the chip (the Board dock). */
  prefix?: string;
  /** The toast's View: open that agent. Without it the toast has no View. */
  onViewAgent?: (agent: string) => void;
  /** Esc in an empty composer (the Board dock closes). */
  onClose?: () => void;
  /** Show the recipient's queued / delivered chip above the box (QueueSlot). */
  queueSlot?: boolean;
  /** Focus the input when it mounts (the Board dock). */
  autoFocus?: boolean;
  /** How long a picked model waits for the transcript to confirm it (default MODEL_CONFIRM_MS). */
  modelConfirmMs?: number;
  testID?: string;
}

export function Composer(props: ComposerProps) {
  // The draft survives navigation (v6 F1): with a store it lives in store/drafts.ts, keyed by this
  // composer's place (testID), the project and the view's agent.
  const localDraft = signal("");
  const key = () => (props.store ? draftKey(props.testID ?? "composer", props.store.currentProject() ?? null, props.recipient ?? props.agent) : null);
  const draft = Object.assign(
    () => {
      const k = key();
      return k ? draftOf(k) : localDraft();
    },
    {
      set: (v: string) => {
        const k = untracked(key);
        if (k) setDraft(k, v);
        else localDraft.set(v);
      },
    },
  );
  const sending = signal(false);
  const error = signal<string | null>(null);
  /** The last file listing for an `@query` (written only when the listing arrives). */
  const fetched = signal<{ q: string; list: string[] } | null>(null);
  // The recipient: the one picked for this view's agent, else the first (a new view agent, as
  // when the workspace shows another agent, readdresses the draft).
  const first = () => props.recipient ?? props.agent;
  const picked = signal<{ base: string; name: string } | null>(null);
  const to = () => (picked()?.base === first() ? picked()!.name : first());
  const setTo = (name: string) => picked.set({ base: first(), name });
  const menuOpen = signal(false);
  const focused = signal(false);
  const note = signal<SentNote | null>(null);
  const switching = signal(false);
  let input: InputRef | undefined;
  let cmdEnter = false;
  let unbindCmdEnter: (() => void) | undefined;
  cleanup(() => unbindCmdEnter?.());
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => noteTimer !== undefined && clearTimeout(noteTimer));

  effect(() => {
    const d = props.draft?.();
    if (d != null) {
      draft.set(d);
      props.onDraftTaken?.();
    }
  });

  // ⌘L focuses the input (ignore the value the counter has when it mounts).
  let seen = untracked(composerFocusRequest);
  effect(() => {
    const n = composerFocusRequest();
    if (n !== seen) {
      seen = n;
      input?.focus();
    }
  });

  const options = (): RecipientOption[] => (props.store ? recipientsOf(props.store.liveAgentViews(), { leadFirst: props.recipient === "lead" }) : []);
  const names = () => options().map((o) => o.name);
  const self = () => to() === props.agent;
  const target = () => options().find((o) => o.name === to()) ?? null;
  const view = () => (self() || !props.store ? null : props.store.agentView(to()));
  const harness = () => target()?.harness ?? (self() ? props.harness : "claude");
  const busy = () => (self() ? props.busy : !!view()?.busy);
  const stopping = () => (self() && props.stopping !== undefined ? props.stopping : !!props.store?.agentView(to())?.stopping);

  /** A draft edit: `@agent ` at the start switches the recipient and drops the token. */
  const edit = (value: string) => {
    const hit = props.store ? leadingAgent(value, names()) : null;
    if (hit) setTo(hit.name);
    draft.set(hit ? hit.rest : value);
  };

  // `@query`: agents first (a lone `@name` at the start), then files of the query's directory.
  const agentPicks = () => {
    const m = /^@([\w.-]*)$/.exec(draft());
    if (!m || !props.store) return [];
    const q = m[1].toLowerCase();
    return names().filter((n) => n.toLowerCase().startsWith(q) && n !== to());
  };
  // Files for the current `@query`: a listing for an older query shows nothing. The effect only
  // starts the listing; the signal is written when it arrives (never inside the effect's run).
  const picks = computed(() => {
    const q = mentionQuery(draft());
    const f = fetched();
    return q != null && props.files && f?.q === q ? f.list : [];
  });
  effect(() => {
    const q = mentionQuery(draft());
    if (q == null || !props.files) return;
    const slash = q.lastIndexOf("/");
    const dir = slash >= 0 ? q.slice(0, slash) : "";
    const rest = q.slice(slash + 1).toLowerCase();
    props
      .files(dir)
      .then((list) => fetched.set({ q, list: list.filter((p) => p.split("/").pop()!.toLowerCase().startsWith(rest)).slice(0, 8) }))
      .catch(() => fetched.set({ q, list: [] }));
  });

  const slash = () => {
    const q = slashQuery(draft());
    return q == null ? [] : (SLASH_COMMANDS[harness()] ?? SLASH_COMMANDS.claude).filter((c) => c.startsWith(`/${q}`));
  };

  /** Types into the recipient's pane (the view's agent through the workspace's path). */
  const typeTo = (text: string) => (self() || !props.store ? props.typeToTerminal(text) : props.store.typeToPane(to(), text));

  const showNote = (n: SentNote) => {
    note.set(n);
    if (noteTimer !== undefined) clearTimeout(noteTimer);
    noteTimer = undefined;
    // A held message's note stays while it waits (it turns into "Sent" below).
    if (n.how !== "held") noteTimer = setTimeout(() => note.set(null), 6000);
  };
  effect(() => {
    const n = note();
    if (n?.how === "held" && props.store && !props.store.queue()[n.agent]) untracked(() => showNote({ agent: n.agent, how: "sent" }));
  });

  const run = async (fn: () => Promise<unknown>) => {
    if (sending()) return;
    sending.set(true);
    error.set(null);
    try {
      await fn();
      draft.set("");
    } catch (e) {
      error.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };
  /** Sent, delivered, queued, or held until the recipient is ready (v6 F1): never dropped. */
  const sendText = async (t: string) => {
    const store = props.store;
    if (!store) return props.send(t);
    const name = to();
    const mine = self();
    const reason = notReadyReason(store.agentView(name));
    const how = await sendOrHold(store, name, t, () => (mine ? props.send(t) : store.prompt(name, t)));
    if (how === "delivered") markDelivered(store.currentProject() ?? null, name, t);
    // "Sent" toasts only for another agent; the rest is said by the chip above the box when the
    // slot shows, else by the note (the workspace's own chip already shows a plain queue).
    const say = how === "sent" ? !mine : !props.queueSlot && !(mine && how === "queued");
    if (say) showNote({ agent: name, how, reason });
    return how;
  };
  /** ⏎: a slash command goes into the pane; anything else is sent or queued. */
  const submit = () => {
    const t = draft().trim();
    if (!t) return;
    if (cmdEnter) {
      cmdEnter = false;
      return void run(() => typeTo(t));
    }
    if (/^\/\S+$/.test(t)) return void run(() => typeTo(t));
    void run(() => sendText(t));
  };
  const typeNow = () => {
    const t = draft().trim();
    if (t) void run(() => typeTo(t));
  };
  const pick = (name: string) => {
    setTo(name);
    menuOpen.set(false);
    input?.focus();
  };
  /** `@` and attach: start a mention at the end of the draft (the picker opens on it). */
  const mention = () => {
    const d = draft();
    draft.set(d === "" || /\s$/.test(d) ? `${d}@` : `${d} @`);
    input?.focus();
  };

  // Model, newest evidence first: a pick the transcript has not confirmed yet (MODEL_CONFIRM_MS),
  // the transcript's last `/model` result ("Set model to Opus 5.5"), the launch model
  // (AgentSummary.model, which never follows /model), else the harness's name ("claude").
  const pendingModel = signal<{ agent: string; alias: string; count: number; stop: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const clearPending = () => {
    const p = untracked(pendingModel);
    if (!p) return;
    clearTimeout(p.timer);
    p.stop();
    pendingModel.set(null);
  };
  cleanup(clearPending);
  /** 0.52: team_status's `model` is the live one (it follows `/model`; `launch_model` is set
   * apart), so no transcript is read for it. Null on older hosts. */
  const liveModel = (agent: string): string | null | undefined => {
    const a = props.store?.agents().find((x) => x.name === agent || x.id === agent);
    if (!a || !("launch_model" in a)) return undefined;
    return typeof a.model === "string" && a.model ? a.model : null;
  };
  const switched = (agent: string) => modelSwitchOf(props.store?.transcript(agent) ?? []);
  const launchModel = () => {
    if (self() && props.model) return props.model;
    const a = props.store?.agents().find((x) => x.name === to());
    return typeof a?.model === "string" && a.model ? a.model : null;
  };
  /** The model known for the recipient (null: unknown, the chip names the harness). */
  /** The pick still waiting: a newer `/model` result in the transcript confirms it (whatever it names wins). */
  const waiting = (agent: string) => {
    const p = pendingModel();
    if (!p || p.agent !== agent) return null;
    const live = liveModel(agent);
    if (live !== undefined) return live && modelMatches(live, p.alias) ? null : p;
    return switched(agent).count <= p.count ? p : null;
  };
  const knownModel = () => {
    const p = waiting(to());
    if (p) return friendlyModel(p.alias);
    const live = liveModel(to());
    if (live !== undefined && !(self() && props.model)) return live ? friendlyModel(live) : null;
    const l = switched(to()).model ?? launchModel();
    return l ? friendlyModel(l) : null;
  };
  const model = () => knownModel() ?? harness();
  const models = () => HARNESS_MODELS[harness()] ?? [];
  const pickModel = (alias: string) => {
    const agent = to();
    clearPending();
    error.set(null);
    // 0.52: the live model confirms the pick (agent.state pushes the change): no transcript watch.
    const live = untracked(() => liveModel(agent)) !== undefined;
    const count = live ? 0 : untracked(() => switched(agent).count);
    const stop = props.store && !self() && !live ? props.store.watchTranscript(agent) : () => undefined;
    const timer = setTimeout(() => {
      if (untracked(pendingModel)?.agent !== agent) return;
      const unconfirmed = !!untracked(() => waiting(agent));
      clearPending();
      if (unconfirmed) error.set(`${agent} did not confirm the switch to ${alias}: showing ${untracked(model)}`);
    }, props.modelConfirmMs ?? MODEL_CONFIRM_MS);
    pendingModel.set({ agent, alias, count, stop, timer });
    typeTo(`/model ${alias}`).catch((e) => {
      clearPending();
      error.set(errorText(e));
    });
  };

  // Autonomy: parsed from the recipient's pane footer (Claude Code only).
  const pane = () => props.store?.agentView(to())?.pane ?? null;
  const screen = () => (pane() ? props.store!.paneText()[pane()!] ?? null : null);
  // The footer is read first: a shift+tab shows there at once, while 0.52's permission_mode only
  // moves with the agent's next hook. Without a screen (nobody reads the pane) the host's mode.
  const hostMode = () => {
    const a = props.store?.agents().find((x) => x.name === to() || x.id === to());
    return autonomyOfMode(typeof a?.permission_mode === "string" ? a.permission_mode : null);
  };
  const autonomy = () => (harness() === "claude" ? (autonomyOf(screen()) ?? hostMode()) : null);
  const setAutonomy = async (want: Autonomy) => {
    const p = pane();
    if (!p || !props.store || switching()) return;
    switching.set(true);
    error.set(null);
    try {
      // shift+tab cycles the modes; re-read the screen after each press, at most one full cycle.
      for (let i = 0; i < 4 && autonomy() !== want; i++) {
        await props.store.paneKeys(p, ["shift+tab"]);
        for (let w = 0; w < 10 && autonomyOf(props.store.paneText()[p]) === autonomyOf(screen()); w++) await sleep(60);
        await sleep(150);
      }
      if (autonomy() !== want) error.set(`${to()} did not switch to ${AUTONOMY_LABEL[want]} (its mode: ${AUTONOMY_LABEL[autonomy() ?? "ask"]})`);
    } catch (e) {
      error.set(errorText(e));
    } finally {
      switching.set(false);
    }
  };

  // The budget: the host's, else the model's context window (it follows /model), else derived.
  const meter = () => {
    if (self()) return composerMeter(props.contextUsed, props.tokens, props.budget ?? ownBudget() ?? modelBudget(knownModel()));
    const v = view();
    return v ? composerMeter(null, v.contextTokens, v.contextBudget ?? modelBudget(knownModel())) : null;
  };
  const ownBudget = () => props.store?.agentView(props.agent)?.contextBudget ?? null;

  const replying = () => self() && !!props.replyTo;
  const placeholder = () =>
    replying()
      ? `Reply to ${props.replyTo}…`
      : props.terminal && self()
      ? `Message ${to()}…  Enter queues while busy · ${shortcutLabel("mod+enter")} types straight into the terminal`
      : `Message ${to()}…`;
  const sendTip = () => (replying() ? "Reply ⏎" : busy() ? "Queue ⏎" : "Send ⏎");
  const canSend = () => !!draft().trim() && !sending();

  return (
    <View testID={props.testID ?? "composer"} class="gap-1.5">
      <If when={props.queueSlot && props.store}>
        <QueueSlot store={props.store!} agent={to()} canAct={props.store!.canAct()} onEdit={(t) => (draft.set(t), input?.focus())} onOpen={props.onViewAgent} />
      </If>
      <If when={menuOpen() && props.store}>
        <RecipientMenu testID="recipient-menu" options={options()} current={to()} onPick={pick} onClose={() => menuOpen.set(false)} />
      </If>
      <If when={agentPicks().length > 0 || picks().length > 0 || slash().length > 0}>
        <View testID="composer-picker" class="gap-0.5 rounded-lg border border-border bg-popover p-1">
          <Each of={agentPicks()}>
            {(n) => (
              <BaseButton
                testID={`composer-pick-agent-${n()}`}
                accessibilityLabel={`Send to ${n()}`}
                onPress={() => (draft.set(""), pick(n()))}
                class="h-7 flex-row items-center gap-2 rounded-md px-2 hover:bg-raised">
                <Icon name="at-sign" size={13} color="muted-foreground" />
                <Text class="text-[12.5px] leading-[16px] font-medium text-popover-foreground">{n()}</Text>
              </BaseButton>
            )}
          </Each>
          <Each of={picks().length ? picks() : slash()}>
            {(p) => (
              <BaseButton
                testID={`composer-pick-${p()}`}
                accessibilityLabel={p()}
                onPress={() => draft.set(picks().length ? insertMention(draft(), p()) : `${p()} `)}
                class="h-7 flex-row items-center rounded-md px-2 hover:bg-raised">
                <Text class="font-mono text-[12.5px] leading-[16px] text-popover-foreground">{p()}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
      <View
        testID="composer-box"
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
        class={`rounded-xl border bg-surface ${focused() ? "border-primary" : "border-border"} ${props.mini ? "flex-row items-center gap-2 px-3 py-1" : "gap-2 px-3.5 pb-2.5 pt-3"}`}>
        <If when={mentionsOf(draft()).length > 0 && !props.mini}>
          <View testID="composer-chips" class="flex-row flex-wrap gap-1">
            <Each of={mentionsOf(draft())}>
              {(m) => <Text class="rounded-[4px] bg-primary/20 px-1.5 font-mono text-[12px] leading-[18px] text-tone-blue">{`@${m()}`}</Text>}
            </Each>
          </View>
        </If>
        <Input
          testID="composer-input"
          ref={(r: InputRef) => {
            input = r;
            if (props.autoFocus) queueMicrotask(() => r.focus());
          }}
          multiline
          submitBehavior="submit"
          class={`${props.mini ? "flex-1" : "min-h-[22px] max-h-[200px]"} text-[14px] leading-[20px] text-foreground`}
          placeholder={placeholder()}
          value={draft()}
          onChange={(e) => edit(e.value)}
          onFocus={() => {
            unbindCmdEnter?.();
            // A multiline input keeps Cmd/Ctrl+Enter from onKeyDown: take it while focused.
            unbindCmdEnter = keymap.bind(
              "mod+enter",
              () => {
                cmdEnter = true;
                submit();
                cmdEnter = false;
              },
              { when: "always", overFocused: true },
            );
          }}
          onBlur={() => {
            unbindCmdEnter?.();
            unbindCmdEnter = undefined;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !draft() && props.onClose) props.onClose();
          }}
          onSubmit={submit}
        />
        {/* BB-08: the row stays inside the box: the chips (recipient, model, mode) shrink and
            truncate, the buttons (Stop, Send) never shrink. */}
        <View testID="composer-footer" class={`${props.mini ? "shrink-0" : "min-w-0"} flex-row items-center gap-2`}>
          <If when={!props.mini}>
            <View class="min-w-0 shrink">
            <RecipientChip
              testID="composer-recipient"
              name={to()}
              harness={harness()}
              prefix={props.prefix}
              open={menuOpen()}
              disabled={!props.store}
              onPress={() => menuOpen.set(!menuOpen())}
            />
            </View>
            <Tipped text="Mention a file or an agent (@)">
              <IconButton testID="composer-at" icon="at-sign" label="Mention" tone="muted" size="sm" onPress={mention} />
            </Tipped>
            <If when={props.files}>
              <Tipped text="Attach a project file">
                <IconButton testID="composer-attach" icon="paperclip" label="Attach a project file" tone="muted" size="sm" onPress={mention} />
              </Tipped>
            </If>
            <If when={models().length > 0} else={<Label testID="composer-model" size="sm" tone="muted" truncate class="min-w-0 shrink">{model()}</Label>}>
              <View class="min-w-0 shrink">
              <Menu
                testID="composer-model-menu"
                placement="top"
                items={models().map((m): MenuEntry => ({ id: m, label: m, checked: modelMatches(model(), m) }))}
                onSelect={pickModel}
                trigger={
                  <View testID="composer-model" accessibilityLabel={`Model: ${model()}`} class="h-6 min-w-0 flex-row items-center gap-1 rounded-md px-1.5 hover:bg-raised">
                    <Text testID="composer-model-label" class="min-w-0 shrink line-clamp-1 text-[13px] leading-[16px] text-muted-foreground">{model()}</Text>
                    <Icon name="chevron-down" size={12} color="muted-foreground" />
                  </View>
                }
              />
              </View>
            </If>
            <If when={autonomy()}>
              <View class="min-w-0 shrink">
              <Menu
                testID="composer-autonomy-menu"
                placement="top"
                items={(Object.keys(AUTONOMY_LABEL) as Autonomy[]).map((a): MenuEntry => ({ id: a, label: AUTONOMY_LABEL[a], checked: a === autonomy() }))}
                onSelect={(a) => void setAutonomy(a as Autonomy)}
                trigger={
                  <View testID="composer-autonomy" accessibilityLabel={`Autonomy: ${AUTONOMY_LABEL[autonomy()!]}`} class="h-6 min-w-0 flex-row items-center gap-1 rounded-md px-1.5 hover:bg-raised">
                    <Icon name="shield-alert" size={13} color={autonomy() === "bypass" ? "tone-amber" : "muted-foreground"} />
                    <Text testID="composer-autonomy-label" class="min-w-0 shrink line-clamp-1 text-[13px] leading-[16px] text-muted-foreground">
                      {switching() ? "Switching…" : AUTONOMY_LABEL[autonomy()!]}
                    </Text>
                    <Icon name="chevron-down" size={12} color="muted-foreground" />
                  </View>
                }
              />
              </View>
            </If>
            <View class="flex-1" />
            <If when={meter()}>
              <View
                testID="composer-context"
                accessibilityLabel={meter()?.tip ?? meter()?.label ?? ""}
                tooltip={meter()?.tip ? <Tip text={meter()!.tip!} mono /> : undefined}
                class="shrink-0 flex-row items-center gap-2"
              >
                <View class="h-1 w-14 overflow-hidden rounded-full bg-raised">
                  <View class="h-1 bg-muted-foreground" style={{ width: `${Math.round((meter()?.fill ?? 0) * 100)}%` }} />
                </View>
                <Text testID="composer-context-label" class="font-mono text-[12px] leading-[16px] text-faint">{meter()?.label ?? ""}</Text>
              </View>
            </If>
          </If>
          <If when={props.terminal && self() && draft().trim()}>
            <ActionButton testID="composer-type" label="Type" trailing="⌘⏎" kind="ghost" size="sm" onPress={typeNow} />
          </If>
          <If when={busy()}>
            <BaseButton
              testID="composer-stop"
              accessibilityLabel={stopping() ? `Stopping ${to()}` : `Stop ${to()}`}
              disabled={stopping()}
              onPress={() => (self() || !props.store ? props.stop() : void props.store.stopAgent(to()).catch((e) => error.set(errorText(e))))}
              class={`h-[26px] shrink-0 flex-row items-center gap-1.5 rounded-md border border-border px-2 ${stopping() ? "opacity-60" : "hover:bg-raised"}`}>
              <Icon name="square" size={12} color="foreground" />
              <Text testID="composer-stop-label" class="text-[12.5px] leading-[16px] font-medium text-foreground">{stopping() ? "Stopping…" : "Stop"}</Text>
              <If when={!props.mini && !stopping()}>
                <Text class="rounded-[4px] bg-raised px-1 font-mono text-[10.5px] leading-[14px] text-muted-foreground">esc</Text>
              </If>
            </BaseButton>
          </If>
          <If
            when={!props.mini}
            else={
              <BaseButton
                testID="composer-send"
                accessibilityLabel={sendTip()}
                disabled={!canSend()}
                busy={sending()}
                onPress={submit}
                class={`h-[26px] shrink-0 flex-row items-center rounded-md border border-border px-2 hover:bg-raised ${canSend() ? "" : "opacity-50"}`}>
                <Text class="text-[12.5px] leading-[16px] font-medium text-foreground">{sendTip()}</Text>
              </BaseButton>
            }>
            <BaseButton
              testID="composer-send"
              accessibilityLabel={sendTip()}
              disabled={!canSend()}
              busy={sending()}
              tooltip={<Tip text={sendTip()} />}
              onPress={submit}
              class={`h-7 w-7 shrink-0 items-center justify-center rounded-full ${canSend() ? "bg-primary hover:opacity-90" : "bg-raised"}`}>
              <Icon name="arrow-up" size={15} strokeWidth={2.25} color={canSend() ? "primary-foreground" : "muted-foreground"} />
            </BaseButton>
          </If>
        </View>
      </View>
      <If when={note()}>
        <View testID="composer-sent" class="h-8 flex-row items-center gap-2 self-start rounded-lg border border-border bg-popover px-3">
          <Icon name={note()!.how === "held" ? "circle-dashed" : "circle-check"} size={14} color={note()!.how === "held" ? "tone-amber" : "tone-green"} />
          <Text testID="composer-sent-text" class="text-[12.5px] leading-[16px] text-popover-foreground">
            {sentNoteText(note()!)}
          </Text>
          <If when={props.onViewAgent}>
            <BaseButton testID="composer-sent-view" accessibilityLabel={`View ${note()!.agent}`} onPress={() => props.onViewAgent!(note()!.agent)} class="rounded-md px-1 hover:bg-raised">
              <Text class="text-[12.5px] leading-[16px] font-medium text-tone-blue">{note()!.how === "held" ? `Open ${note()!.agent}` : "View"}</Text>
            </BaseButton>
          </If>
          <IconButton testID="composer-sent-close" icon="x" label="Dismiss" tone="muted" size="sm" onPress={() => note.set(null)} />
        </View>
      </If>
      <If when={error()}>
        <Label testID="composer-error" size="sm" tone="red">{`✖ ${error()}`}</Label>
      </If>
    </View>
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A hover tooltip around a control. */
function Tipped(props: { text: string; children: JSX.Element }) {
  return <View class="shrink-0" tooltip={<Tip text={props.text} />}>{props.children}</View>;
}

function Tip(props: { text: string; mono?: boolean }) {
  return (
    <View class="rounded-sm border border-border bg-popover px-2 py-1">
      <Text class={`${props.mono ? "font-mono" : ""} text-[11px] leading-[14px] text-popover-foreground`}>{props.text}</Text>
    </View>
  );
}

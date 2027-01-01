// The composer's recipient (design/v5-GAPS.md §11): the chip "to ◉ worker-2 ⌄"
// at the left of the toolbar and its menu of live agents (harness, name,
// role · task, state pill, ⌘-number), "lead" first on the Board, type to
// filter. The Board's empty box and its ⌘L dock (C4) use the same pieces.
// Plain props: the Composer maps the store's agent views with recipientsOf.
import { keymap, platform, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { AgentView } from "../../store";
import { agentOrder } from "../overlays/entries";
import { HarnessIcon, Icon, KeyChip, StatePill, type PillState } from "../../ui";

/** One agent the composer can address. */
export interface RecipientOption {
  name: string;
  harness: string;
  role: string | null;
  /** The task id it works on, if any. */
  task: string | null;
  state: PillState;
  /** BB-25: its ⌘-number, the sidebar's and the palette's (⌘2 opens it there); none past 9. */
  number?: number;
}

/**
 * The live agents as recipients, in the sidebar's order (lead, workers, reviewers: BB-25) and
 * numbered as the sidebar and the palette number them (⌘1…⌘9). An agent without a pane (a
 * reviewer the host runs elsewhere) can't take a message and is left out, keeping the others'
 * numbers. `leadFirst` is kept for callers: the order always has the lead first.
 */
export function recipientsOf(views: readonly AgentView[], _opts: { leadFirst?: boolean } = {}): RecipientOption[] {
  return agentOrder([...views])
    .map(
      (v, i): RecipientOption & { pane: boolean } => ({
        name: v.name,
        harness: v.harness,
        role: v.role,
        task: v.task?.id ?? null,
        state: v.state as PillState,
        number: i < 9 ? i + 1 : undefined,
        pane: !!v.pane,
      }),
    )
    .filter((o) => o.pane)
    .map(({ pane: _pane, ...o }) => o);
}

/** The options whose name, role or task contains `query` (case ignored). */
export function filterRecipients(options: readonly RecipientOption[], query: string): RecipientOption[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [...options];
  return options.filter((o) => [o.name, o.role ?? "", o.task ?? ""].some((s) => s.toLowerCase().includes(q)));
}

/**
 * `@agent` at the start of the draft: the agent it names and the text without it, or null.
 * Only a known agent counts (`@src/x.ts` stays a file mention); the match ignores case.
 */
export function leadingAgent(draft: string, names: readonly string[]): { name: string; rest: string } | null {
  const m = /^@([\w.-]+)(\s+|$)/.exec(draft);
  if (!m || !m[2]) return null; // still typing the name: wait for the space
  const name = names.find((n) => n.toLowerCase() === m[1].toLowerCase());
  return name ? { name, rest: draft.slice(m[0].length) } : null;
}

// ------------------------------------------------------------------ not ready (v6 F1)

/** The parts of an agent view that say whether it can take a prompt now. */
export type ReadinessView = Pick<AgentView, "name" | "needsInput" | "confirm" | "busy"> & { hostState?: string | null };

/**
 * Why `v` cannot take a prompt now, as the chip says it ("trust prompt open"), or null when it can.
 * A plain question never holds a message back: the message is the reply.
 */
export function notReadyReason(v: ReadinessView | null | undefined): string | null {
  if (!v) return null;
  const n = v.needsInput;
  if (n?.kind === "question" && n.title === "Trust this folder?") return "trust prompt open";
  if (v.confirm) return "host confirm open";
  if (n?.kind === "permission" || n?.kind === "yes_no") return "permission prompt open";
  if (n?.prompt === "plan") return "plan approval open";
  if (n && (n.prompt === "choice" || n.options.length > 0)) return "question open";
  if (v.hostState === "blocked") return "blocked";
  return null;
}

/** The host refused a prompt because the agent cannot take one now ("… is not ready (blocked);
 * nothing was sent"): the text is held and sent later, not lost. */
export function isNotReadyError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: unknown } | null)?.message;
  return typeof m === "string" && /\bnot ready\b/i.test(m);
}

/** "sends when lead is ready (trust prompt open)". */
export function holdWording(agent: string, reason: string | null): string {
  return `sends when ${agent} is ready${reason ? ` (${reason})` : ""}`;
}

/** What a send did: delivered and started, delivered to a busy agent (it runs after the current
 * turn), queued on the host, or held in the app until the agent is ready. */
export type SendOutcome = "sent" | "delivered" | "queued" | "held";

/** The store calls sendOrHold needs (structural: tests may pass a fake). */
export interface HoldStore {
  agentView(name: string): (ReadinessView & { busy?: boolean }) | null;
  queuePrompt(agent: string, text: string): unknown;
}

/**
 * Sends `text` through `send`. When `agent` cannot take a prompt now (a trust or permission box,
 * or the host says it is not ready) the text is held in the store's queue instead (its chip
 * auto-sends once the agent is ready): never dropped, never a silent failure. Any other error
 * rejects (the caller shows it inline and keeps the draft).
 */
export async function sendOrHold(store: HoldStore, agent: string, text: string, send: () => Promise<"sent" | "queued" | void>): Promise<SendOutcome> {
  const before = store.agentView(agent);
  // A trust dialog always refuses prompts: hold it without a failing call.
  if (before?.needsInput?.kind === "question" && before.needsInput.title === "Trust this folder?") {
    store.queuePrompt(agent, text);
    return "held";
  }
  try {
    const how = await send();
    if (how === "queued") return "queued";
    return before?.busy ? "delivered" : "sent";
  } catch (e) {
    if (!isNotReadyError(e)) throw e;
    store.queuePrompt(agent, text);
    return "held";
  }
}

/** "role · task" under a recipient's name (workers: the task alone). */
export const recipientDetail = (o: RecipientOption): string =>
  [o.role && o.role !== "worker" ? o.role : null, o.task].filter(Boolean).join(" · ");

export interface RecipientChipProps {
  /** The addressed agent's name. */
  name: string;
  harness: string;
  /** "to" before the chip (the Board dock and empty box). */
  prefix?: string;
  open?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** The chip: harness icon 14 + name + chevron, raised, h-24, radius 6. */
export function RecipientChip(props: RecipientChipProps) {
  const id = () => props.testID ?? "recipient";
  return (
    <View class="shrink-0 flex-row items-center gap-1.5">
      <If when={props.prefix}>
        <Text class="text-[12.5px] leading-[16px] text-muted-foreground">{props.prefix!}</Text>
      </If>
      <BaseButton
        testID={id()}
        accessibilityLabel={`Recipient: ${props.name}`}
        disabled={props.disabled}
        selected={props.open}
        onPress={props.onPress}
        tooltip={props.disabled ? undefined : <Tip text="Choose who gets this message" />}
        class="h-6 flex-row items-center gap-1.5 rounded-md bg-raised px-2 hover:bg-surface1 selected:bg-surface1">
        <HarnessIcon harness={props.harness} size={16} />
        <Text testID={`${id()}-name`} class="text-[12.5px] leading-[16px] font-medium text-strong">{props.name}</Text>
        <If when={!props.disabled}>
          <Icon name="chevron-down" size={12} color="muted-foreground" />
        </If>
      </BaseButton>
    </View>
  );
}

export interface RecipientMenuProps {
  options: RecipientOption[];
  /** The addressed agent (checked in the list). */
  current: string;
  onPick: (name: string) => void;
  onClose: () => void;
  testID?: string;
}

/** The menu: a filter field over the agents; ⏎ picks the first match, Esc closes. */
export function RecipientMenu(props: RecipientMenuProps) {
  const id = () => props.testID ?? "recipient-menu";
  const query = signal("");
  const shown = () => filterRecipients(props.options, query());
  // Esc closes it, also from the composer's input: a focused native input keeps Escape from its
  // own onKeyDown, so the key is bound while the menu is mounted.
  keymap.bind("escape", () => props.onClose(), { when: "always" });
  return (
    <View testID={id()} class="gap-0.5 rounded-lg border border-border bg-popover p-1">
      <Input
        testID={`${id()}-filter`}
        class="h-7 rounded-md px-2 text-[13px] leading-[18px] text-popover-foreground"
        placeholder="Send to…"
        value={query()}
        onChange={(e) => query.set(e.value)}
        onSubmit={() => {
          const first = shown()[0];
          if (first) props.onPick(first.name);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") return props.onClose();
          // ⌘1…⌘9 picks the row showing that number (the sidebar's numbering, BB-25).
          const n = Number(e.key);
          const hit = n >= 1 ? shown().find((o) => o.number === n) : undefined;
          if ((e.modifiers.platform || e.modifiers.control) && hit) props.onPick(hit.name);
        }}
      />
      <If when={shown().length === 0}>
        <Text testID={`${id()}-empty`} class="px-2 py-1 text-[12.5px] leading-[16px] text-muted-foreground">No agent matches</Text>
      </If>
      {/* Keyed by name: the options are rebuilt on every agent-view update (a live host ticks
          several times a second), and rows keyed by object identity were remade under the
          mouse, so they never kept a hover or finished a click (v5 real-host round). */}
      <Each of={shown()} key={(o) => o.name}>
        {(o) => (
          <BaseButton
            testID={`${id()}-${o().name}`}
            accessibilityLabel={`Send to ${o().name}`}
            selected={o().name === props.current}
            onPress={() => props.onPick(o().name)}
            class="h-8 flex-row items-center gap-2 rounded-md px-2 hover:bg-raised selected:bg-raised">
            <HarnessIcon harness={o().harness} size={16} />
            <Text class="text-[13px] leading-[18px] font-medium text-popover-foreground">{o().name}</Text>
            <Text class="flex-1 text-[12px] leading-[16px] text-muted-foreground line-clamp-1">{recipientDetail(o())}</Text>
            <StatePill state={o().state} />
            <If when={o().number}>
              <KeyChip testID={`${id()}-${o().name}-key`} keys={`${modKey()}${o().number}`} />
            </If>
          </BaseButton>
        )}
      </Each>
    </View>
  );
}

const modKey = () => (platform.os === "macos" || platform.os === "ios" ? "⌘" : "Ctrl+");

function Tip(props: { text: string }) {
  return (
    <View class="rounded-sm border border-border bg-popover px-2 py-1">
      <Text class="text-[11.5px] leading-[14px] text-popover-foreground">{props.text}</Text>
    </View>
  );
}

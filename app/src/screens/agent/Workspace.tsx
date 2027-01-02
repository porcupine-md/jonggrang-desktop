// The v4 agent workspace (v4-SPEC §3.1-3.2; 01, 02, 03 PNGs): the default
// desktop view of an agent. A 52 pt header (harness, name, role · harness,
// task chip → drawer, status pill, Conversation | Terminal remembered per
// agent, split, rail toggle, ⋯), the Conversation (transcript, approval card,
// queued chip, composer) or the Terminal (the framed live pane, the
// detected-prompt bar, the composer), and the right rail. A split shows two
// agents side by side, each with its own header and a mini composer; the
// focused one has a blue outline (⌘\ splits, ⌘⌥←/→ moves the focus).
import { Clipboard, cleanup, computed, effect, type KeyEvent, keymap, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { taskStepLabel, type AgentState, type Store } from "../../store";
import { ConfirmDialog, type ConfirmSpec, HarnessIcon, Icon, IconButton, type IconName, KeyChip, Label, Menu, type MenuEntry, StatePill as KitStatePill } from "../../ui";
import type { NavItem } from "../types";
import { shortcutLabel } from "../../shell/menu";
import { AgentView } from "../panes/AgentView";
import { createPaneController } from "../panes/controller";
import { stopSpec, tildePath } from "../panes/model";
import { HeaderButton } from "../panes/PaneIcons";
import { ApprovalCard, PromptBar, waitTick } from "./ApprovalCard";
import { Composer, QueueSlot } from "./Composer";
import { PlanCard, QuestionHint } from "./QuestionHint";
import { isPlainQuestion } from "../../store/agentModel";
import { type Density, density, railOpen, setTabOf, tabOf, type WorkspaceTab } from "./model";
import { Rail } from "./Rail";
import { TranscriptList } from "./Transcript";

/** What the workspace needs from the shell. */
export interface WorkspaceShell {
  open(item: NavItem, mode?: "preview" | "pin" | "tab" | "split"): void;
  inspect(item: NavItem | null): void;
  /** Opens the task drawer (v4-task-drawer) at a tab / file; without it the inspector shows the agent. */
  openTask?(id: string, opts?: { tab?: string; file?: string }): void;
}

export interface WorkspaceProps {
  store: Store;
  shell: WorkspaceShell;
  item: NavItem;
}

/** The tokens in the agent's context window (team_status `context_tokens`). Not `usage`: that is the
 * session's running total (input, cache reads, ...) and read "135364k / 309429k" on a real host. */
export function contextTokens(summary: Record<string, unknown> | undefined): number | null {
  const t = summary?.context_tokens;
  return typeof t === "number" && t >= 0 ? t : null;
}

/** The §2 status as a pill: tinted text, no glyph (v5 §1.1; the kit's StatePill). */
export function StatePill(props: { state: AgentState; testID?: string; label?: string }) {
  return <KitStatePill testID={props.testID} state={props.state} label={props.label} />;
}

/** Conversation | Terminal segmented tabs, each with its icon; icon-only when `iconOnly` (narrow split). */
function Segmented(props: { tab: WorkspaceTab; onTab: (t: WorkspaceTab) => void; compact?: boolean; iconOnly?: boolean }) {
  const seg = (id: WorkspaceTab, label: string, icon: IconName) => (
    <BaseButton
      testID={`tab-${id}`}
      accessibilityLabel={`${label} (${shortcutLabel(id === "conversation" ? "mod+j" : "mod+t")})`}
      onPress={() => props.onTab(id)}
      class={`flex-row gap-1.5 rounded-md px-2.5 ${props.compact ? "h-6" : "h-7"} items-center justify-center ${props.tab === id ? "bg-raised" : "hover:bg-raised/50"}`}>
      <Icon testID={`tab-${id}-icon`} name={icon} size={14} tone={props.tab === id ? "strong" : "muted"} />
      <If when={!props.iconOnly}>
        <Text class={`text-[13px] leading-[16px] ${props.tab === id ? "text-strong" : "text-muted-foreground"}`}>{label}</Text>
      </If>
    </BaseButton>
  );
  return (
    <View testID="workspace-tabs" class="shrink-0 flex-row items-center gap-0.5 rounded-lg border border-hairline bg-surface p-0.5">
      {seg("conversation", "Conversation", "message-square")}
      {seg("terminal", "Terminal", "square-terminal")}
    </View>
  );
}

interface PanelProps extends WorkspaceProps {
  /** Part of a split: compact header, mini composer, maximise / close. */
  split?: boolean;
  focused: boolean;
  onFocus?: () => void;
  onClose?: () => void;
  onMaximize?: () => void;
  /** Split with another agent (single panel only). */
  onSplit?: (agent: string) => void;
  /** Written by the panel: its key handler (the workspace forwards keys to the focused panel). */
  keys?: { handle?: (e: KeyEvent) => boolean };
}

/** Below this width (pt) a single panel hides its rail and the header's secondary text (BB-04). */
export const NARROW_PANEL = 900;

/** A small tooltip box. */
const Tip = (props: { text: string }) => (
  <View class="rounded-sm border border-border bg-popover px-2 py-1">
    <Text class="text-[12px] leading-[16px] text-popover-foreground">{props.text}</Text>
  </View>
);

/** One agent: header, body and composer. */
export function AgentPanel(props: PanelProps) {
  const s = props.store;
  const c = createPaneController(s, () => props.item);
  cleanup(c.dispose);
  const name = () => c.label();
  const view = () => s.agentView(name());
  const tab = () => tabOf(name());
  const confirm = signal<ConfirmSpec | null>(null);
  const editDraft = signal<string | null>(null);
  /** The panel's width: a narrow split panel draws icon-only tabs. */
  const width = signal(0);
  const now = signal(Date.now());
  /** The composer (or another input in the panel) has the keyboard focus. */
  const inputFocused = signal(false);

  // Keep the scrollback polled for the transcript while this panel shows it.
  // Keyed on the pane too: the first snapshot may know the agent before its pane.
  const paneId = computed(() => view()?.pane ?? null);
  effect(() => {
    const n = name();
    if (!n || !paneId() || tab() !== "conversation") return;
    return untracked(() => s.watchTranscript(n));
  });
  effect(() => {
    if (props.focused && name()) untracked(() => s.setFocusedAgent(name()));
  });

  const canAct = () => s.canAct() && !!c.pane();
  const needs = () => (canAct() ? (view()?.needsInput ?? null) : null);
  /** A plain question: no card, a hint above the composer, Enter replies at once. */
  const question = () => (isPlainQuestion(needs()) && !view()?.confirm ? needs() : null);
  /** A box that reads keys: permission / trust (ApprovalCard) or plan / picker (PlanCard). */
  const box = () => (needs() && !question() ? needs() : null);
  /** The ApprovalCard is up: it owns the digit and Esc keys while this panel is focused. */
  const cardShows = () => tab() === "conversation" && !!box() && !box()!.prompt;
  /** Clearly busy (program_status): Stop shows and Enter queues; otherwise Enter sends at once. */
  const busy = () => !!view()?.busy;
  /** BB-13: a "done" agent whose task still waits in approval reads the task's step ("In review"),
   * from the shared task-step model; every other state keeps the pill's own label. */
  const pillLabel = () => (view()?.state === "done" && view()?.task?.status === "approval" ? taskStepLabel("approval") : undefined);
  /**
   * A box in the pane reads keys as answers (permission, question, host confirm): text + Enter typed
   * there would pick an option, so the composer never types into the pane while one is up (the same
   * rule as the store's prompt queue).
   */
  const awaitingAnswer = () => {
    const v = view();
    if (isPlainQuestion(v?.needsInput)) return !!v?.confirm;
    if (v?.needsInput || v?.confirm) return true;
    const ps = (c.pane() as { program_status?: { state?: string; kind?: string } | null } | null)?.program_status;
    return ps?.state === "blocked" && (ps.kind === "permission" || ps.kind === "question");
  };
  const typeToTerminal = async (t: string) => {
    if (awaitingAnswer()) throw new Error(`${name()} is waiting for an answer: answer its prompt first`);
    await s.typeToPane(name(), t);
  };
  const task = () => view()?.task ?? c.task();
  const since = () => s.attention().find((x) => x.agent === name() && x.needsInput)?.since ?? null;
  // BB-23: "waiting Ns" ticks every second for the first minute, then every 15 s.
  // Keyed on the value, not on attention() (it changes every poll and would re-arm the timer forever).
  const sinceAt = computed(since);
  effect(() => {
    const step = waitTick(sinceAt(), now());
    const t = setTimeout(() => now.set(Date.now()), step);
    return () => clearTimeout(t);
  });
  /**
   * BB-04: a narrow panel (a shell split at 1280 leaves ~500 pt each) hides its rail and the
   * header's role / task title, and draws icon-only tabs: each conversation keeps a usable column.
   */
  const narrow = () => width() > 0 && width() < NARROW_PANEL;
  /** When the plain question was asked: the host's state_since, else the Inbox item's age, else when it showed here. */
  const shownAt = computed(() => (question() ? Date.now() : null));
  const questionSince = () => (view()?.stateSince ? view()!.stateSince! * 1000 : (since() ?? shownAt()));
  const harness = () => view()?.harness ?? c.agent()?.kind ?? "claude";
  const summary = () => s.agents().find((a) => a.name === name()) as Record<string, unknown> | undefined;
  const openTask = (id: string, opts?: { tab?: string; file?: string }) =>
    props.shell.openTask ? props.shell.openTask(id, opts) : props.shell.inspect(props.item);
  const answer = (key: string) => void s.approve(name(), key).catch((e) => s.lastError.set(String(e)));
  const fail = (e: unknown) => s.lastError.set(String(e));
  /** The plan as the agent wrote it: its last message before the prompt. */
  const planText = () => {
    const items = s.transcript(name());
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type === "user") return null;
      if (it.type === "assistant" && it.text.trim()) return it.text;
    }
    return null;
  };
  /** A key, then (once the prompt has closed) text typed into the pane. */
  const keyThenType = async (key: string, text: string, prompt: boolean) => {
    await s.approve(name(), key);
    await new Promise((r) => setTimeout(r, 400));
    if (prompt) await s.prompt(name(), text);
    else await s.typeToPane(name(), text);
  };
  const setTab = (t: WorkspaceTab) => setTabOf(name(), t);
  /** Why the Conversation is empty: no pane to read (gone, or in a session this connection does not list), else no output yet. */
  const emptyText = () =>
    c.pane() || view()?.pane
      ? "Nothing in this agent's scrollback yet."
      : `${name()} has no pane here: it may have left the team or run in another candi session.`;

  const splitTargets = (): MenuEntry[] =>
    s.agentViews()
      .filter((v) => v.name !== name() && v.pane)
      .map((v) => ({ id: v.name, label: v.name }));
  const more = (): MenuEntry[] => {
    const list: MenuEntry[] = (["summary", "normal", "verbose"] as Density[]).map((d) => ({
      id: `density-${d}`,
      label: d[0].toUpperCase() + d.slice(1),
      checked: density() === d,
    }));
    if (canAct()) {
      list.push({ id: "restart", label: "Restart Agent", separator: true }, { id: "stop", label: "Stop Agent…", destructive: true });
      list.push({ id: "copy", label: "Copy Pane Id" });
    }
    return list;
  };
  const onMenu = (id: string) => {
    if (id.startsWith("density-")) density.set(id.slice(8) as Density);
    else if (id === "restart") c.restart();
    else if (id === "stop") confirm.set(stopSpec(name(), task()?.id, c.stop));
    else if (id === "copy") {
      const p = c.pane();
      if (p) void Clipboard.writeText(p.id);
    }
  };

  if (props.keys)
    props.keys.handle = (e) => {
      const mod = e.modifiers.platform || e.modifiers.control;
      if (mod && !e.modifiers.alt && (e.key === "j" || e.key === "J")) return setTab("conversation"), true;
      if (mod && !e.modifiers.alt && (e.key === "t" || e.key === "T")) return setTab("terminal"), true;
      // The ApprovalCard answers its own Esc (a window binding, BB-03): deny here only for the
      // other boxes, or the agent gets two keys (a second Escape interrupts it after the deny).
      if (e.key === "Escape" && box() && !cardShows()) {
        const deny = box()!.options.find((o) => /^no\b/i.test(o.label));
        answer(deny && !/\(esc\)/i.test(deny.label) ? deny.key : "Escape");
        return true;
      }
      return false;
    };

  // BB-01: Esc stops a busy agent (the shortcut sheet's "Stop the agent"), from the composer too:
  // the same busy signal shows the Stop button. Bound at the window level (a panel's onKeyDown never
  // sees Esc) only while this panel has the focus, the agent is busy, no prompt box or question is
  // up (Esc denies / is the card's then) and no Stop is pending (one interrupt). A focused
  // component's own Esc (a drawer, a menu) still wins over it.
  const escStops = computed(() => !!props.focused && canAct() && busy() && !box() && !question() && !view()?.stopping);
  effect(() => {
    if (!escStops()) return;
    const off = keymap.bind("escape", () => void s.stopAgent(name()).catch(() => undefined), { when: "always" });
    return off;
  });

  const files = async (dir: string) => {
    const l = await s.filesList({ path: dir || undefined, depth: 1, limit: 200 });
    return l.entries.map((f) => (f.type === "dir" ? `${f.path}/` : f.path));
  };

  const composer = (terminal: boolean) => (
    <If when={canAct()}>
      <View class="min-w-0" onFocusIn={() => inputFocused.set(true)} onFocusOut={() => inputFocused.set(false)}>
      <Composer
        agent={name()}
        harness={harness()}
        busy={busy() && !question()}
        stopping={!!view()?.stopping}
        replyTo={question() ? name() : null}
        terminal={terminal}
        mini={props.split}
        model={typeof summary()?.model === "string" ? (summary()!.model as string) : null}
        contextUsed={c.agent()?.context_used ?? null}
        tokens={contextTokens(summary())}
        draft={editDraft}
        onDraftTaken={() => editDraft.set(null)}
        send={(t) => s.prompt(name(), t)}
        typeToTerminal={typeToTerminal}
        stop={() => void s.stopAgent(name()).catch(() => undefined)}
        files={files}
        store={s}
        queueSlot
        onViewAgent={(n) => {
          // The agent's own pane and this project/machine (the view's item may carry neither),
          // as the sidebar opens it: the shell finds that agent's tab instead of none.
          const base = props.item.kind === "agent" ? props.item : null;
          const pane = s.agentView(n)?.pane ?? null;
          props.shell.open({ kind: "agent", name: n, pane, project: base?.project ?? s.currentProject() ?? null, machine: base?.machine ?? s.conn().machine ?? null });
        }}
      />
      </View>
    </If>
  );

  return (
    <View
      testID={props.split ? "split-panel" : "agent-panel"}
      onPress={props.onFocus}
      class={`flex-1 flex-col bg-background ${props.split ? `rounded-lg border ${props.focused ? "border-tone-blue" : "border-hairline"}` : ""}`}>
      {/* Header */}
      <View testID="workspace-header" onLayout={(e) => width.set(e.bounds.size.width)} class={`${props.split ? "h-11" : "h-[52px]"} flex-row items-center gap-2.5 border-b border-hairline px-4`}>
        <HarnessIcon testID="workspace-harness" harness={harness()} size={20} />
        <Label testID="workspace-name" size="lg" tone="strong" truncate class="shrink">{name()}</Label>
        <If when={!props.split && !narrow()}>
          <Label size="sm" tone="muted" class="shrink-0">{[view()?.role ?? c.agent()?.role, harness()].filter(Boolean).join(" · ")}</Label>
        </If>
        <If when={task()}>
          <BaseButton
            testID="workspace-task"
            accessibilityLabel={`Task ${task()!.id}`}
            onPress={() => openTask(task()!.id)}
            class="shrink flex-row items-center gap-1.5 rounded-md bg-surface px-2 h-7 hover:bg-raised">
            <Icon testID="workspace-task-icon" name="square-check" size={14} tone="muted" />
            <Text class="shrink-0 font-mono text-[12.5px] leading-[16px] text-strong">{task()!.id}</Text>
            <If when={!props.split && !narrow()}>
              <Text class="shrink text-[12.5px] leading-[16px] text-muted-foreground line-clamp-1">{task()!.title}</Text>
            </If>
          </BaseButton>
        </If>
        <If when={view()}>
          <View class="shrink-0">
            <StatePill testID="workspace-status" state={view()!.state} label={pillLabel()} />
          </View>
        </If>
        <View class="flex-1" />
        <Segmented tab={tab()} onTab={setTab} compact={props.split} iconOnly={(props.split || narrow()) && width() > 0 && width() < 640} />
        <If when={!props.split}>
          <If
            when={splitTargets().length > 0 && props.onSplit}
            else={
              <View tooltip={<Tip text="No other agent has a pane to split with" />}>
                <IconButton testID="workspace-split" icon="split" label="Split with… (no other agent has a pane)" size="sm" tone="muted" disabled />
              </View>
            }>
            <Menu
              testID="workspace-split-menu"
              trigger={<IconButton testID="workspace-split" icon="split" label={"Split with… (⌘\\)"} size="sm" tone="muted" />}
              items={splitTargets()}
              onSelect={(id) => props.onSplit?.(id)}
            />
          </If>
          <If when={!narrow()}>
            <IconButton testID="workspace-rail" icon="inspector" size="sm" tone="muted" selected={railOpen()} label={railOpen() ? "Hide the right rail" : "Show the right rail"} onPress={() => railOpen.set(!railOpen())} />
          </If>
          <Menu testID="workspace-menu" trigger={<HeaderButton testID="workspace-more" icon="more" label="More" />} items={more()} onSelect={onMenu} />
        </If>
        <If when={props.split}>
          <HeaderButton testID="split-maximize" icon="zoom" label="Maximise" onPress={props.onMaximize} />
          <IconButton testID="split-close" icon="close" label="Close" size="sm" tone="muted" onPress={props.onClose} />
        </If>
      </View>

      <View class="flex-1 flex-row">
        <View class="flex-1 flex-col">
          <If
            when={tab() === "conversation"}
            else={
              <View testID="workspace-terminal" class={`flex-1 flex-col ${props.split ? "gap-2 pb-2" : "gap-3 p-4"}`}>
                {/* A split panel is the frame already: its terminal is unframed, with no bar (v5 §3). */}
                <View testID="workspace-terminal-frame" class={`flex-1 overflow-hidden ${props.split ? "" : "rounded-lg border border-hairline"}`}>
                  <AgentView store={s} shell={Object.assign({}, props.shell as object, { paneFocused: () => props.focused }) as never} item={props.item} c={c} framed bare={props.split} />
                </View>
                <View class={`gap-3 ${props.split ? "px-2" : ""}`}>
                  <If when={box()}>
                    <PromptBar needs={box()!} onAnswer={answer} />
                  </If>
                  {composer(true)}
                </View>
              </View>
            }>
            <TranscriptList items={s.transcript(name())} density={density()} agent={name()} onDiff={(f) => task() && openTask(task()!.id, { tab: "changes", file: f })} onOpenTerminal={() => setTab("terminal")} emptyText={emptyText()} />
            <View class="gap-2 px-6 pb-4">
              <If when={box() && !box()!.prompt}>
                <ApprovalCard
                  agent={name()}
                  needs={box()!}
                  since={since()}
                  now={now()}
                  cwd={c.pane()?.cwd ? tildePath(c.pane()!.cwd!) : null}
                  onAnswer={answer}
                  active={props.focused}
                  keepFocus={inputFocused}
                />
              </If>
              <If when={box()?.prompt}>
                <PlanCard
                  agent={name()}
                  needs={box()!}
                  plan={box()!.prompt === "plan" ? planText() : null}
                  since={since()}
                  now={now()}
                  onAnswer={answer}
                  onFeedback={(k, t) => void keyThenType(k, t, true).catch(fail)}
                  onOther={(k, t) => void keyThenType(k, t, false).catch(fail)}
                />
              </If>
              <If when={question()}>
                <QuestionHint agent={name()} needs={question()!} since={questionSince()} now={now()} onReply={(t) => void s.prompt(name(), t).catch(fail)} />
              </If>
              {/* v6 F11: queued, then "Delivered · runs after the current turn" until the agent starts it.
                  The composer shows it (for its recipient); read-only shows it without the composer. */}
              <If when={!canAct()}>
                <QueueSlot store={s} agent={name()} canAct={false} onEdit={() => undefined} />
              </If>
              {composer(false)}
            </View>
          </If>
        </View>
        <If when={!props.split && !narrow() && railOpen()}>
          <Rail store={s} agent={name()} task={task()} openTask={openTask} />
        </If>
      </View>
      <ConfirmDialog spec={confirm()} onClose={() => confirm.set(null)} />
    </View>
  );
}

const nameOf = (i: NavItem | null) => (i && i.kind === "agent" ? i.name : "");

/** The workspace: one agent, or a split of two (the second chosen by the user). */
export function Workspace(props: WorkspaceProps) {
  const s = props.store;
  const second = signal<NavItem | null>(null);
  const focus = signal<0 | 1>(0);
  const keys: [{ handle?: (e: KeyEvent) => boolean }, { handle?: (e: KeyEvent) => boolean }] = [{}, {}];
  const splitWith = (agent: string) => {
    const base = props.item.kind === "agent" ? props.item : null;
    second.set({ kind: "agent", name: agent, project: base?.project ?? null, machine: base?.machine ?? null });
    focus.set(1);
  };
  const firstOther = () => s.agentViews().find((v) => v.pane && props.item.kind === "agent" && v.name !== props.item.name)?.name;
  const onKeyDown = (e: KeyEvent) => {
    const mod = e.modifiers.platform || e.modifiers.control;
    if (mod && e.key === "\\") {
      if (second()) second.set(null);
      else if (firstOther()) splitWith(firstOther()!);
      return;
    }
    if (mod && e.modifiers.alt && (e.key === "ArrowLeft" || e.key === "ArrowRight") && second()) {
      focus.set(e.key === "ArrowLeft" ? 0 : 1);
      return;
    }
    keys[second() ? focus() : 0].handle?.(e);
  };
  const team = () => {
    const v = s.agentViews();
    const n = (st: AgentState) => v.filter((x) => x.state === st).length;
    return [`${n("working")} working`, `${n("needs-you")} needs you`, `${n("failed")} failed`, `${n("blocked")} blocked`].join(" · ");
  };
  const maximize = (i: 0 | 1) => {
    if (i === 1 && second()) props.shell.open(second()!, "tab");
    second.set(null);
    focus.set(0);
  };

  return (
    <View testID="agent-workspace" class="flex-1 flex-col bg-background" onKeyDown={onKeyDown}>
      <If
        when={second()}
        else={<AgentPanel {...props} focused onSplit={splitWith} keys={keys[0]} />}>
        <View testID="workspace-split" class="flex-1 flex-row gap-2 p-2">
          <AgentPanel {...props} split focused={focus() === 0} onFocus={() => focus.set(0)} onClose={() => (second.set(null), focus.set(0))} onMaximize={() => maximize(0)} keys={keys[0]} />
          <AgentPanel {...props} item={second()!} split focused={focus() === 1} onFocus={() => focus.set(1)} onClose={() => (second.set(null), focus.set(0))} onMaximize={() => maximize(1)} keys={keys[1]} />
        </View>
        <View testID="split-status" class="h-7 flex-row items-center gap-3 border-t border-hairline px-4">
          <Label size="sm" tone="muted">{`Split · ${nameOf(props.item)} | ${nameOf(second())}`}</Label>
          <KeyChip testID="split-key-split" keys={shortcutLabel("mod+\\")} label="split" />
          <KeyChip testID="split-key-focus" keys={`${shortcutLabel("mod+alt+left")}→`} label="move focus" />
          <View class="flex-1" />
          <Label testID="split-team" size="sm" tone="muted">{team()}</Label>
        </View>
      </If>
    </View>
  );
}

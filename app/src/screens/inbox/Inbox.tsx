// v4 attention inbox (design/v4-SPEC.md §3.5, design/previews/v4/06-inbox.png):
// the store's attention items (store.attention()) in four sections — Needs you,
// Reviews waiting for you, Failed gates, Done · unread — with segments, Mark all
// read, item cards per kind and a key hint bar. Items leave on their own when the
// store's cause ends; E hides one locally until its cause goes and comes back.
import { cleanup, effect, keymap, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { AttentionItem, GateLog, Store } from "../../store";
import { isPlainQuestion } from "../../store/agentModel";
import { ActionButton, Banner, HarnessIcon, Icon, KeyChip, Label, Pill, type IconName } from "../../ui";
import { heldList, type Held } from "../../ui/holdOrder";
import type { ScreenProps, ShellApi } from "../types";
import {
  SECTION_LABEL,
  SEGMENTS,
  answerRefusal,
  answerTarget,
  countsOf,
  digitAnswer,
  failureMessage,
  focusedId,
  gateFailure,
  headerLine,
  inSegment,
  inboxKey,
  itemVerb,
  kindPill,
  moveFocus,
  nextNeedsYou,
  promptButtons,
  pruneDismissed,
  quickReplies,
  rowKeyOf,
  segmentCount,
  unanswered,
  visibleItems,
  type GateFailure,
  type InboxKeyAction,
  type PromptButton,
  type Segment,
} from "./attention";
import { commandLine, jonggrangAllowKey, isJonggrangToolPrompt, isReadingPrompt, promptDetail } from "../agent/model";
import { AnswerButtonView, type AnswerStyle } from "../agent/ApprovalCard";
import type { AnswerButton } from "../agent/model";
import { autoAllowCount, autoAllowOn, setAutoAllow } from "./autoAllow";
import { ageLabel, projectName } from "./model";
import { shortcutLabel } from "../../shell/menu";

// ---------------------------------------------------------------- task opener

export type TaskTab = "overview" | "conversation" | "changes" | "gate" | "activity";
type TaskOpener = (id: string, opts?: { tab?: TaskTab }) => void;
let taskOpener: TaskOpener | null = null;

/**
 * How the inbox opens a task (Open review, Gate log, ⏎ on a review / failed item).
 * The shell sets it to the drawer's `openTaskDrawer`; unset, the store's task detail
 * (`store.openTask`) is loaded for the inspector.
 */
export function setInboxTaskOpener(fn: TaskOpener | null): void {
  taskOpener = fn;
}

function openTask(store: Store, id: string, tab: TaskTab): void {
  if (taskOpener) taskOpener(id, { tab });
  else void store.openTask(id).catch(() => {});
}

/** The test id of an item (`permission:worker-1` → `inbox-item-permission-worker-1`). */
export const itemTestId = (it: { id: string }) => `inbox-item-${it.id.replace(/[^A-Za-z0-9_-]+/g, "-")}`;

// ---------------------------------------------------------------- actions

/** A reply field has the focus: its keys are text, not inbox commands. */
const typing = signal(false);

interface Ctx {
  store: Store;
  shell: ShellApi;
  fail: (e: unknown) => void;
  /** A short notice (an answer refused because its prompt is gone). */
  notice: (text: string) => void;
  /** The card's prompt was answered from here: it leaves the list at once. */
  answered: (it: AttentionItem) => void;
}

const run = (c: Ctx, p: Promise<unknown>) => void p.catch(c.fail);

/**
 * Answers the prompt of the card `it` (v6 F5): the card's agent and prompt go with the answer,
 * and it is sent only while that agent still shows that prompt. Otherwise a short notice; the
 * answer never goes to another agent or to a newer prompt.
 */
function answerCard(c: Ctx, it: AttentionItem, send: (agent: string) => Promise<unknown>): void {
  const target = answerTarget(it);
  const refused = answerRefusal(target, target ? c.store.agentView(target.agent)?.needsInput : null);
  if (refused) {
    c.notice(refused);
    return;
  }
  c.answered(it);
  run(c, send(target!.agent));
}

function openItem(c: Ctx, it: AttentionItem): void {
  if ((it.kind === "review" || it.kind === "failed") && it.task) {
    openTask(c.store, it.task.id, it.kind === "review" ? "changes" : "gate");
    return;
  }
  if (it.kind === "done" && it.pane) c.store.markSeen(it.pane);
  // BB-27: a done row is a task: it opens the task's drawer (the agent only when there is none).
  if (it.kind === "done" && it.task) {
    openTask(c.store, it.task.id, "overview");
    return;
  }
  if (it.agent) c.shell.open({ kind: "agent", name: it.agent, pane: it.pane });
  else if (it.task) openTask(c.store, it.task.id, "overview");
}

function openAgent(c: Ctx, it: AttentionItem): void {
  if (it.agent) c.shell.open({ kind: "agent", name: it.agent, pane: it.pane });
}

// ---------------------------------------------------------------- small parts

function Mono(props: { text: string; tone?: "strong" | "muted" | "faint" | "red" | "text"; testID?: string; truncate?: boolean }) {
  const tone = () =>
    ({ strong: "text-strong", muted: "text-muted-foreground", faint: "text-faint", red: "text-tone-red", text: "text-foreground" })[props.tone ?? "text"];
  return <Text testID={props.testID} class={`font-mono text-[12px] leading-[18px] ${tone()} ${props.truncate ? "line-clamp-1" : ""}`}>{props.text}</Text>;
}

function TaskChip(props: { it: AttentionItem }) {
  return (
    <If when={props.it.task}>
      <View testID={`${itemTestId(props.it)}-task`} class="h-5 flex-row items-center gap-1.5 rounded-[4px] bg-raised px-1.5">
        <Mono text={props.it.task!.id} tone="muted" />
        <Label size="xs" tone="muted" truncate>{props.it.task!.title}</Label>
      </View>
    </If>
  );
}

/** A button with its key cap ("Allow once 1", "Deny esc"). */
function KeyButton(props: {
  label: string;
  hint?: string;
  icon?: IconName;
  kind?: "attention" | "neutral" | "primary" | "ghost" | "outline" | "danger";
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return <ActionButton testID={props.testID} label={props.label} icon={props.icon} keyHint={props.hint} kind={props.kind ?? "neutral"} size="md" disabled={props.disabled} onPress={props.onPress} />;
}

/** "Open agent" with the arrow-up-right icon (v5 §6). */
function OpenAgent(props: { c: Ctx; it: AttentionItem; testID?: string }) {
  return <ActionButton testID={props.testID} label="Open agent" icon="arrow-up-right" kind="ghost" size="md" onPress={() => openAgent(props.c, props.it)} />;
}

/** A small icon + label line ("circle-check gate passed"). */
function IconLine(props: { icon: IconName; text: string; tone: "green" | "muted"; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.text} class="flex-row items-center gap-1.5">
      <Icon name={props.icon} size={14} tone={props.tone} />
      <Label size="sm" tone={props.tone}>{props.text}</Label>
    </View>
  );
}

function MonoBlock(props: { children: any; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-col gap-0.5 rounded-[6px] bg-background px-3 py-2">
      {props.children}
    </View>
  );
}

// ---------------------------------------------------------------- bodies per kind

const STYLE_OF: Record<PromptButton["kind"], AnswerStyle> = { danger: "deny", ghost: "ghost", outline: "outline", attention: "primary" };

function PermissionBody(props: { c: Ctx; it: AttentionItem }) {
  const n = () => props.it.needsInput!;
  const buttons = () => promptButtons(n());
  const tid = () => itemTestId(props.it);
  const detail = () => [isReadingPrompt(n()) ? null : n().title, promptDetail(n())].filter(Boolean).join(" · ");
  const note = () => {
    const a = buttons().find((b) => b.allows?.length)?.allows;
    return a && (a.length > 1 || !buttons().some((b) => b.label.includes(a[0]))) ? `Always allow adds: ${a.join(", ")}` : null;
  };
  // The workspace card's button: Deny and Allow once keep their size, the choices between them
  // truncate (full label as the tooltip), so the row never wraps.
  const key = (b: PromptButton) => (
    <AnswerButtonView
      testID={`${tid()}-key-${b.hint}`}
      b={{ key: b.key, label: b.label, hint: b.hint, role: b.kind === "danger" ? "deny" : b.kind === "attention" ? "once" : "other", allows: b.allows } as AnswerButton}
      style={STYLE_OF[b.kind]}
      onAnswer={() => answerCard(props.c, props.it, (a) => props.c.store.approve(a, b.key))}
    />
  );
  const allowTeam = () => {
    setAutoAllow(true, props.c.store);
    const k = jonggrangAllowKey(n());
    if (k) answerCard(props.c, props.it, (a) => props.c.store.approve(a, k));
  };
  return (
    <View class="flex-col gap-2">
      <MonoBlock testID={`${tid()}-command`}>
        <Mono text={commandLine(n())} tone={isReadingPrompt(n()) ? "muted" : "strong"} />
        <If when={detail()}>
          <Mono text={detail().split("\n").slice(0, 4).join("\n")} tone="faint" />
        </If>
        <If when={note()}>
          <Mono testID={`${tid()}-allow-note`} text={note()!} tone="faint" />
        </If>
      </MonoBlock>
      <View testID={`${tid()}-actions`} class="flex-row items-center gap-2">
        <View class="shrink-0">
          <OpenAgent testID={`${tid()}-open`} c={props.c} it={props.it} />
        </View>
        <View class="flex-1" />
        <If when={props.c.store.canAct()}>
          <View class="min-w-0 shrink flex-row items-center gap-2">
            <Each of={buttons().filter((b) => b.kind === "danger")} key={(b) => b.key}>
              {(b) => key(b())}
            </Each>
            <View class="w-3 shrink-0" />
            <Each of={buttons().filter((b) => b.kind !== "danger")} key={(b) => b.key}>
              {(b) => key(b())}
            </Each>
          </View>
        </If>
      </View>
      <If when={props.c.store.canAct() && isJonggrangToolPrompt(n()) && !autoAllowOn(props.c.store)}>
        <View class="flex-row items-center gap-2">
          <ActionButton testID={`${tid()}-allow-jonggrang`} label="Always allow jonggrang tools for this team" icon="check" kind="ghost" size="sm" onPress={allowTeam} />
          <Label size="sm" tone="faint" truncate class="flex-1">shell commands and edits still ask</Label>
        </View>
      </If>
    </View>
  );
}

/** v6 F7: the team's approval mode, above the list: ask for everything, or let the app answer
 * jonggrang's own tools (tasks, leases, messages, memory) with Always allow. */
function AutonomyRow(props: { store: Store }) {
  const on = () => autoAllowOn(props.store);
  const count = () => autoAllowCount()[projectName(props.store) ?? ""] ?? 0;
  return (
    <If when={props.store.online() && props.store.canAct() && projectName(props.store)}>
      <View testID="inbox-autonomy" class="flex-row flex-wrap items-center gap-2 border-b border-hairline px-5 py-1.5">
        <Label size="sm" tone="muted">Approvals</Label>
        <ActionButton testID="inbox-autonomy-ask" label="Ask for every tool" kind={on() ? "ghost" : "outline"} size="sm" onPress={() => setAutoAllow(false, props.store)} />
        <ActionButton testID="inbox-autonomy-jonggrang" label="Always allow jonggrang tools" kind={on() ? "outline" : "ghost"} size="sm" onPress={() => setAutoAllow(true, props.store)} />
        <Label testID="inbox-autonomy-text" size="sm" tone="faint" truncate class="flex-1">
          {on()
            ? `jonggrang tools are answered with Always allow for this team${count() ? ` · ${count()} so far` : ""}; shell commands and edits still ask`
            : "Every tool asks. “Auto mode” on a card lets Claude decide everything itself."}
        </Label>
      </View>
    </If>
  );
}

function QuestionBody(props: { c: Ctx; it: AttentionItem }) {
  const n = () => props.it.needsInput!;
  const text = signal("");
  const tid = () => itemTestId(props.it);
  const send = () => {
    const t = text().trim();
    if (!t || !props.it.agent) return;
    const plain = isPlainQuestion(n());
    // A plain question: agent_prompt `answer` (clears it at once); a box: typed into the pane.
    answerCard(props.c, props.it, (a) => {
      text.set("");
      return plain ? props.c.store.answer(a, t) : props.c.store.typeToPane(a, t, true);
    });
  };
  return (
    <View class="flex-col gap-2">
      <Label testID={`${tid()}-question`} tone="strong">{n().question || n().title}</Label>
      <If when={props.c.store.canAct()}>
        <View class="flex-row flex-wrap items-center gap-2">
          <Input
            testID={`${tid()}-reply`}
            class="h-8 min-w-48 flex-1 rounded-[6px] bg-background px-3 font-sans text-[13px] text-foreground"
            placeholder={`Reply to ${props.it.agent ?? "agent"}…`}
            value={text()}
            onChange={(e) => text.set(e.value)}
            onSubmit={send}
            onFocus={() => typing.set(true)}
            onBlur={() => typing.set(false)}
          />
          <Each of={quickReplies(n())} key={(o) => o.key}>
            {(o) => <KeyButton testID={`${tid()}-chip-${o().key}`} label={o().label} onPress={() => answerCard(props.c, props.it, (a) => props.c.store.approve(a, o().key))} />}
          </Each>
          <If when={n().kind === "yes_no"}>
            <Each of={promptButtons(n())} key={(b) => b.key}>
              {(b) => <KeyButton testID={`${tid()}-key-${b().hint}`} label={b().label} hint={b().hint} kind={b().kind} onPress={() => answerCard(props.c, props.it, (a) => props.c.store.approve(a, b().key))} />}
            </Each>
          </If>
        </View>
      </If>
    </View>
  );
}

function ConfirmBody(props: { c: Ctx; it: AttentionItem }) {
  const cf = () => props.it.confirm!;
  const host = () => props.c.store.conn().machine ?? "the host";
  return (
    <View class="flex-row items-center gap-2">
      <Label testID={`${itemTestId(props.it)}-confirm`} class="flex-1" tone="muted">
        {`Confirm ${cf().tool}${cf().why ? ` (${cf().why})` : ""} in candi on ${host()}${cf().client ? ` · from ${cf().client}` : ""}`}
      </Label>
      <OpenAgent c={props.c} it={props.it} />
    </View>
  );
}

function LeaseBody(props: { c: Ctx; it: AttentionItem }) {
  const l = () => props.it.lease!;
  return (
    <View class="flex-row items-center gap-2">
      <View class="flex-1 flex-col">
        <Mono testID={`${itemTestId(props.it)}-glob`} text={l().glob} tone="strong" />
        <If when={l().reason}>
          <Label size="sm" tone="muted">{l().reason!}</Label>
        </If>
      </View>
      <OpenAgent c={props.c} it={props.it} />
    </View>
  );
}

function ReviewBody(props: { c: Ctx; it: AttentionItem }) {
  const a = () => props.it.approval;
  const tid = () => itemTestId(props.it);
  const others = () => (a()?.lanes ?? []).filter((l) => l.approved).map((l) => `${l.lane} lane approved${l.reviewer ? ` by ${l.reviewer}` : ""}`);
  const commit = () => {
    const c = a()?.commit ?? "";
    return /^[0-9a-f]{7,40}$/.test(c) ? c.slice(0, 7) : "";
  };
  return (
    <View class="flex-row flex-wrap items-center gap-3">
      <IconLine testID={`${tid()}-gate`} icon="circle-check" text="gate passed" tone="green" />
      <If when={commit()}>
        <Mono text={commit()} tone="muted" />
      </If>
      <Each of={others()}>
        {(o) => <IconLine icon="check" text={o()} tone="muted" />}
      </Each>
      <View class="flex-1" />
      <KeyButton testID={`${tid()}-open`} label="Open review" hint="⏎" onPress={() => openItem(props.c, props.it)} />
      <If when={props.c.store.canAct() && props.it.task}>
        <KeyButton testID={`${tid()}-approve`} label="Approve" hint="⌘⏎" kind="primary" onPress={() => run(props.c, props.c.store.reviewApprove(props.it.task!.id))} />
      </If>
    </View>
  );
}

/** The failed gate's log, fetched once per task (gate_log; a host without it shows none). */
function useGateLog(store: Store, task: string | null) {
  const log = signal<GateLog | null>(null);
  const missing = signal(false);
  if (task) {
    store
      .gateLog(task)
      .then((l) => log.set(l))
      .catch(() => missing.set(true));
  }
  return { log, missing };
}

function FailedBody(props: { c: Ctx; it: AttentionItem; failure: () => GateFailure | null; missing: () => boolean; full: () => string | null }) {
  const tid = () => itemTestId(props.it);
  const task = () => (props.it.task?.status === "review" ? props.it.task : null);
  const showLog = signal(false);
  const f = () => props.failure();
  const sendFailure = () => {
    if (!props.it.agent) return;
    run(props.c, props.c.store.prompt(props.it.agent, failureMessage(task()?.id ?? null, f() ?? gateFailure(""))));
  };
  return (
    <View class="flex-col gap-2">
      <If when={f() && (f()!.command || f()!.lines.length > 0)}>
        <MonoBlock testID={`${tid()}-log`}>
          <If when={f()!.command}>
            <Mono text={`$ ${f()!.command}`} tone="faint" />
          </If>
          <Each of={f()!.lines}>
            {(l) => <Mono text={l()} tone="red" />}
          </Each>
          <If when={f()!.summary}>
            <Mono text={f()!.summary!} tone="text" />
          </If>
        </MonoBlock>
      </If>
      <If when={showLog() && props.full()}>
        <Scroll class="max-h-64 rounded-[6px] bg-background px-3 py-2">
          <Mono testID={`${tid()}-fulllog`} text={props.full()!} tone="muted" />
        </Scroll>
      </If>
      <View class="flex-row flex-wrap items-center gap-2">
        <Label class="flex-1" size="sm" tone="faint">
          {task() ? (props.missing() ? "Task is in review, leases released · no gate log" : "Task is in review, leases released") : (props.it.verb ?? "")}
        </Label>
        <If when={props.full()}>
          <ActionButton testID={`${tid()}-gatelog`} label={showLog() ? "Hide log" : "Gate log"} icon="file-text" kind="ghost" size="md" onPress={() => showLog.set(!showLog())} />
        </If>
        <If when={!task()}>
          <OpenAgent c={props.c} it={props.it} />
        </If>
        <If when={props.c.store.canAct() && task()}>
          <KeyButton testID={`${tid()}-retry`} label="Retry" hint="R" onPress={() => run(props.c, props.c.store.taskRetry(task()!.id))} />
        </If>
        <If when={props.c.store.canAct() && props.it.agent && task()}>
          <ActionButton testID={`${tid()}-send`} label={`Send failure to ${props.it.agent}`} icon="send" kind="primary" size="md" onPress={sendFailure} />
        </If>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- cards

function ItemCard(props: { c: Ctx; it: AttentionItem; focused: boolean; now: number; onFocus: () => void; gone?: boolean }) {
  const it = () => props.it;
  const store = props.c.store;
  const harness = () => (it().agent ? (store.agentView(it().agent!)?.harness ?? null) : null);
  const failedTask = () => (it().kind === "failed" && it().task?.status === "review" ? it().task!.id : null);
  // The gate log of a failed item (one fetch per card).
  const gl = useGateLog(store, untracked(failedTask));
  const failure = () => (gl.log() ? gateFailure(gl.log()!.text) : null);
  const pill = () => kindPill(it(), failure()?.failedTests ?? null);
  const border = () => (props.focused ? "border-tone-blue" : it().kind === "failed" ? "border-tone-red/60" : "border-transparent");
  return (
    <View
      testID={itemTestId(it())}
      accessibilityLabel={`${it().agent ?? ""} ${itemVerb(it())}`}
      accessibilityState={{ selected: props.focused, disabled: !!props.gone }}
      onPress={() => {
        if (!props.gone) props.onFocus();
      }}
      style={props.gone ? { pointerEvents: "none" } : undefined}
      class={`flex-col gap-2.5 rounded-[10px] border-[1.5px] bg-surface px-3.5 py-3 ${props.gone ? "opacity-40" : ""} ${border()}`}
    >
      <View class="min-h-6 flex-row items-center gap-2">
        <HarnessIcon harness={harness()} name={it().agent ?? "?"} size={16} />
        <If when={it().agent}>
          <Label tone="strong" medium>{it().agent!}</Label>
        </If>
        <Label testID={`${itemTestId(it())}-verb`} tone="text" truncate>{itemVerb(it())}</Label>
        <TaskChip it={it()} />
        <View class="flex-1" />
        <Pill testID={`${itemTestId(it())}-pill`} label={pill().label} tone={pill().tone} />
        <Label size="xs" tone="faint">{ageLabel(it().since, props.now)}</Label>
      </View>
      <If when={it().kind === "permission" && it().needsInput}>
        <PermissionBody c={props.c} it={it()} />
      </If>
      <If when={(it().kind === "question" || it().kind === "yes_no") && it().needsInput}>
        <QuestionBody c={props.c} it={it()} />
      </If>
      <If when={it().kind === "confirm" && it().confirm}>
        <ConfirmBody c={props.c} it={it()} />
      </If>
      <If when={it().kind === "lease" && it().lease}>
        <LeaseBody c={props.c} it={it()} />
      </If>
      <If when={it().kind === "review"}>
        <ReviewBody c={props.c} it={it()} />
      </If>
      <If when={it().kind === "failed"}>
        <FailedBody c={props.c} it={it()} failure={failure} missing={gl.missing} full={() => gl.log()?.text ?? null} />
      </If>
    </View>
  );
}

function DoneRow(props: { c: Ctx; it: AttentionItem; focused: boolean; now: number; onFocus: () => void; gone?: boolean }) {
  const it = () => props.it;
  const harness = () => (it().agent ? (props.c.store.agentView(it().agent!)?.harness ?? null) : null);
  return (
    <View
      testID={itemTestId(it())}
      role="button"
      accessibilityLabel={`${it().agent ?? ""} finished ${it().task?.id ?? ""}`}
      accessibilityState={{ selected: props.focused, disabled: !!props.gone }}
      onPress={() => {
        if (props.gone) return;
        props.onFocus();
        openItem(props.c, it());
      }}
      style={props.gone ? { pointerEvents: "none" } : undefined}
      class={`h-10 flex-row items-center gap-2.5 rounded-[8px] border-[1.5px] bg-surface px-3.5 ${props.gone ? "opacity-40" : ""} ${props.focused ? "border-tone-blue" : "border-transparent"}`}
    >
      <Icon testID={`${itemTestId(it())}-check`} name="circle-check" size={16} tone="green" />
      <If when={it().task}>
        <Mono text={it().task!.id} tone="muted" />
        <Label class="flex-1" tone="strong" truncate>{it().task!.title}</Label>
      </If>
      <If when={!it().task}>
        <Label class="flex-1" tone="strong" truncate>{`${it().agent ?? "agent"} finished`}</Label>
      </If>
      <HarnessIcon harness={harness()} name={it().agent ?? "?"} size={16} />
      <Label size="sm" tone="muted">{it().agent ?? ""}</Label>
      <Label size="xs" tone="faint">{ageLabel(it().since, props.now)}</Label>
    </View>
  );
}

// ---------------------------------------------------------------- screen

function SegmentTabs(props: { value: Segment; counts: ReturnType<typeof countsOf>; onChange: (s: Segment) => void }) {
  return (
    <View testID="inbox-segments" class="h-8 flex-row items-center rounded-[8px] bg-raised p-0.5">
      <Each of={SEGMENTS} key={(s) => s.id}>
        {(s) => (
          <View
            testID={`inbox-seg-${s().id}`}
            role="tab"
            accessibilityLabel={`${s().label} ${segmentCount(props.counts, s().id)}`}
            accessibilityState={{ selected: props.value === s().id }}
            onPress={() => props.onChange(s().id)}
            class={`h-7 flex-row items-center gap-1.5 rounded-[6px] px-2.5 ${props.value === s().id ? "bg-surface1" : ""}`}
          >
            <Label size="sm" tone={props.value === s().id ? "strong" : "muted"}>{s().label}</Label>
            <Label testID={`inbox-seg-${s().id}-count`} size="xs" tone="faint">{String(segmentCount(props.counts, s().id))}</Label>
          </View>
        )}
      </Each>
    </View>
  );
}

const HINTS: [string, string][] = [
  ["J K", "move"],
  ["⏎", "open"],
  ["E", "mark done"],
  ["1 2 3", "approve the focused prompt"],
];

/** How long an answered card stays hidden while its prompt is still reported (the screen not read
 * again yet): past it, a prompt the answer did not clear shows again. */
export const ANSWERED_HIDE_MS = 5000;
/** The list stops holding still this long after the pointer's last move over it, even when no
 * pointer-leave comes (a window that lost the pointer, a card that took the press). */
export const HOLD_IDLE_MS = 1500;

/** The pointer is over the list and moved in the last HOLD_IDLE_MS: spread `hoverProps`. */
function idleHover() {
  const over = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const moved = () => {
    over.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => over.set(false), HOLD_IDLE_MS);
  };
  cleanup(() => clearTimeout(timer));
  return {
    over,
    hoverProps: {
      onMouseEnter: moved,
      onMouseMove: moved,
      onMouseLeave: () => {
        clearTimeout(timer);
        over.set(false);
      },
    },
  };
}

function HintBar() {
  return (
    <View testID="inbox-hints" class="hidden h-9 flex-row items-center gap-4 border-t border-hairline px-6 md:flex">
      <Each of={HINTS}>
        {(h) => <KeyChip keys={h()[0]} label={h()[1]} />}
      </Each>
      <View class="flex-1" />
      <Label size="sm" tone="muted">Next needs-you item from anywhere</Label>
      <KeyChip keys={shortcutLabel("mod+alt+a")} />
    </View>
  );
}

/** The v4 attention inbox. */
export function InboxScreen(props: ScreenProps) {
  const store = props.store;
  const segment = signal<Segment>("all");
  const picked = signal<string | null>(null);
  const dismissed = signal<string[]>([]);
  const error = signal<string | null>(null);
  const notice = signal<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const showNotice = (text: string) => {
    notice.set(text);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.set(null), 6000);
  };
  cleanup(() => clearTimeout(noticeTimer));
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 30000);
  cleanup(() => clearInterval(timer));
  // Row keys answered from here (optimistic) → when. A live card stays hidden ANSWERED_HIDE_MS (past
  // it, a prompt the answer did not clear shows again); a faded held row of it never shows.
  const answered = signal<Record<string, number>>({});
  /** Bumped when an answered card's hide time runs out (the live filter looks again). */
  const answerTick = signal(0);
  const answerTimers = new Set<ReturnType<typeof setTimeout>>();
  cleanup(() => answerTimers.forEach(clearTimeout));
  const markAnswered = (it: AttentionItem) => {
    if (!it.needsInput) return;
    answered.set({ ...answered(), [rowKeyOf(it)]: Date.now() });
    const h = setTimeout(() => {
      answerTimers.delete(h);
      answerTick.set(answerTick() + 1);
    }, ANSWERED_HIDE_MS);
    answerTimers.add(h);
  };
  /** The answered keys whose live card is still hidden. */
  const hiddenNow = () => {
    answerTick();
    const now = Date.now();
    const a = answered();
    return Object.keys(a).filter((k) => now - a[k] < ANSWERED_HIDE_MS);
  };
  const c: Ctx = { store, shell: props.shell, fail: (e) => error.set(e instanceof Error ? e.message : String(e)), notice: showNotice, answered: markAnswered };

  // An item that left (its cause ended) is forgotten: if it comes back, it shows again.
  effect(() => {
    const items = store.attention();
    const d = untracked(dismissed);
    const next = pruneDismissed(d, items);
    if (next.length !== d.length) dismissed.set(next);
  });

  // Header, segments and section counts all count these: the live items, less the dismissed and
  // the answered ones (never the faded rows the held list keeps).
  const all = () => unanswered(visibleItems(store.attention(), dismissed()), hiddenNow());
  const counts = () => countsOf(all());
  const shown = () => inSegment(all(), segment());
  const ids = () => shown().map((x) => x.id);
  const focused = () => focusedId(ids(), picked());
  const focusedItem = () => shown().find((x) => x.id === focused()) ?? null;
  // v6 F5: while the pointer is over the list, cards keep their places; one that left stays
  // faded where it was and new ones join at the end of their section. A prompt is its own row
  // (rowKeyOf: agent, pane, what it asks), so a new prompt from the same agent never takes the
  // place of the old one, and one prompt is one row whichever source reported it. An answered
  // card never stays faded: it leaves at once.
  const hover = idleHover();
  const held = heldList(shown, rowKeyOf, hover.over);
  // An answered prompt that left the store's items and the held rows is forgotten (the same
  // command asked again shows).
  effect(() => {
    const live = new Set(store.attention().map(rowKeyOf));
    for (const h of held()) live.add(h.key);
    const a = untracked(answered);
    const stale = Object.keys(a).filter((k) => !live.has(k));
    if (stale.length === 0) return;
    // Written outside the observing run so the graph does not re-run from inside it.
    queueMicrotask(() => {
      const next = { ...answered() };
      for (const k of stale) delete next[k];
      answered.set(next);
    });
  });
  const rows = () => {
    const a = answered();
    return held().filter((h) => !(h.gone && h.key in a));
  };
  // A held row whose item left: its own test ids (`…-gone`), never those of the live card.
  const shownItem = (h: Held<AttentionItem>): AttentionItem => (h.gone ? { ...h.item, id: `${h.item.id}:gone` } : h.item);
  const sections = () =>
    (["needs-you", "reviews", "failed", "done"] as const)
      .map((s) => ({ section: s, items: rows().filter((x) => x.item.section === s) }))
      .filter((g) => g.items.length > 0);

  const dismiss = (it: AttentionItem) => {
    if (it.kind === "done" && it.pane) store.markSeen(it.pane);
    else dismissed.set([...dismissed(), it.id]);
  };
  const markAll = () => {
    for (const it of all()) if (it.kind === "done" && it.pane) store.markSeen(it.pane);
  };

  const onKey = (a: InboxKeyAction) => {
    const it = focusedItem();
    switch (a.type) {
      case "move":
        picked.set(moveFocus(ids(), focused(), a.by));
        return;
      case "open":
        if (it) openItem(c, it);
        return;
      case "approve-review":
        if (it?.kind === "review" && it.task && store.canAct()) run(c, store.reviewApprove(it.task.id));
        return;
      case "dismiss":
        if (it) dismiss(it);
        return;
      case "answer": {
        const key = digitAnswer(it, a.digit);
        if (it?.agent && key && store.canAct()) answerCard(c, it, (agent) => store.approve(agent, key));
        return;
      }
      case "deny":
        if (it?.agent && it.kind === "permission" && store.canAct()) answerCard(c, it, (agent) => store.approve(agent, "Escape"));
        return;
      case "retry":
        if (it?.kind === "failed" && it.task?.status === "review" && store.canAct()) run(c, store.taskRetry(it.task.id));
        return;
      case "next-needs-you": {
        const next = nextNeedsYou(all(), focused());
        if (next) {
          if (segment() !== "all" && segment() !== "needs-you") segment.set("all");
          picked.set(next);
        }
        return;
      }
    }
  };

  // 1 / 2 / 3 answer the focused card wherever the focus is inside the Inbox (v6 F13): a click on
  // a card, its command or a button moves the key focus off screen-inbox, whose onKeyDown then never
  // hears the digit. Bound for the screen's life (it unmounts when another view shows); in a split,
  // only while the Inbox's pane has the focus, so a digit never answers a card the user is not on.
  // "notEditing": a digit typed in the question reply field stays text.
  const paneFocused = () => (props.shell as { paneFocused?: () => boolean }).paneFocused?.() ?? true;
  for (const digit of ["1", "2", "3"] as const) {
    keymap.bind(
      digit,
      () => {
        if (paneFocused() && !typing()) onKey({ type: "answer", digit });
      },
      { when: "notEditing" },
    );
  }

  return (
    <View
      testID="screen-inbox"
      class="flex-1 flex-col bg-background"
      focusable
      onKeyDown={(e) => {
        // The reply field takes its own keys (typing J or E there is text, not a command).
        if (typing() || e.defaultPrevented || e.isComposing) return;
        const a = inboxKey(e);
        // Digits go through the keymap above (it hears them from anywhere in the screen).
        if (a && a.type !== "answer") onKey(a);
      }}
    >
      <View testID="inbox-header" class="min-h-[52px] flex-row flex-wrap items-center gap-3 border-b border-hairline px-5 py-2">
        <Label testID="inbox-title" size="lg" tone="strong">Inbox</Label>
        <Label testID="inbox-subtitle" class="flex-1" size="sm" tone="muted" truncate>{headerLine(counts())}</Label>
        <SegmentTabs value={segment()} counts={counts()} onChange={(s) => segment.set(s)} />
        <ActionButton testID="inbox-mark-all" label="Mark all read" icon="check-check" kind="ghost" size="md" disabled={counts().done === 0} onPress={markAll} />
      </View>
      <AutonomyRow store={store} />
      <If when={error()}>
        <View class="px-5 pt-3">
          <Banner testID="inbox-error" tone="red" title="Action failed" message={error()!} />
        </View>
      </If>
      <If when={notice()}>
        <View class="px-5 pt-3">
          <Banner testID="inbox-notice" tone="amber" title="Not sent" message={notice()!} onPress={() => notice.set(null)} />
        </View>
      </If>
      <If
        when={shown().length > 0}
        else={
          <View testID="inbox-empty" class="flex-1 items-center justify-center gap-1">
            <Label tone="strong" medium>{segment() === "all" ? "Nothing needs you" : "Nothing here"}</Label>
            <Label size="sm" tone="muted">{store.online() ? "Prompts, reviews and failed gates show up here." : "Not connected to a machine."}</Label>
          </View>
        }
      >
        <Scroll testID="inbox-list" class="flex-1" {...hover.hoverProps}>
          <View class="w-full max-w-[1200px] flex-col gap-2.5 self-center px-5 pb-8 pt-4">
            <Each of={sections()} key={(g) => g.section}>
              {(g) => (
                <View testID={`inbox-section-${g().section}`} class="flex-col gap-2">
                  <View class="mt-2 h-5 flex-row items-center gap-2">
                    <Label size="xs" tone={g().section === "needs-you" ? "amber" : g().section === "failed" ? "red" : "muted"} medium>{SECTION_LABEL[g().section]}</Label>
                    <Label testID={`inbox-section-${g().section}-count`} size="xs" tone="faint">{String(g().items.filter((x) => !x.gone).length)}</Label>
                  </View>
                  <Each of={g().items} key={(x) => x.key}>
                    {(x) => (
                      <If
                        when={x().item.section === "done"}
                        else={<ItemCard c={c} it={shownItem(x())} gone={x().gone} focused={!x().gone && focused() === x().item.id} now={now()} onFocus={() => picked.set(x().item.id)} />}
                      >
                        <DoneRow c={c} it={shownItem(x())} gone={x().gone} focused={!x().gone && focused() === x().item.id} now={now()} onFocus={() => picked.set(x().item.id)} />
                      </If>
                    )}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </If>
      <HintBar />
    </View>
  );
}

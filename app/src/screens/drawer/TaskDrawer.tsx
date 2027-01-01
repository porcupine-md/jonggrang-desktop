// The v4 task drawer (design/v4-SPEC.md §3.4, design/previews/v4/05-task-drawer.png):
// an 800-wide panel over the Board with a scrim. Head (id, state pill, title,
// people, commit · files · ±, check strip), tabs Overview / Conversation /
// Changes / Gate log / Activity, and the review footer. Esc closes it.
import { cleanup, effect, keymap, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { JSX, ViewRef } from "nsh";
import type { Approval, GateLog, Store, TaskDetail, TranscriptItem } from "../../store";
import { ActionButton, type CheckState as StripState, CheckStrip, HarnessIcon, Icon, Label, V3_RADIUS, errorText } from "../../ui";
import type { ShellApi } from "../types";
import {
  addComment,
  clearComments,
  closeTaskDrawer,
  openTaskDrawer,
  pendingComments,
  removeComment,
  setDrawerTab,
  taskDrawerState,
} from "./controller";
import {
  activityLines,
  approveRule,
  checkStrip,
  clock,
  commentsPrompt,
  diffTotals,
  drawerState,
  gateEmptyText,
  gateLines,
  historyLines,
  isMemoryFile,
  leaseRows,
  lineKey,
  lineNo,
  memoryNotes,
  parseUnifiedDiff,
  rejectReason,
  shortCommit,
  taskAuthor,
  taskConversation,
  taskNote,
  authorLine,
  DRAWER_TABS,
  type ActivityLine,
  type CheckState,
  type DiffFile,
  type DiffLine,
  type DrawerPillTone,
  type DrawerTab,
  type MemoryNote,
} from "./model";
import { shortcutLabel } from "../../shell/menu";
import { stripPasted, systemPrompt } from "../agent/model";

export interface TaskDrawerProps {
  store: Store;
  /** The task id. */
  id: string;
  /** The selected tab (controlled with `onTab`; else the drawer keeps its own, starting here). */
  tab?: DrawerTab;
  onTab?: (tab: DrawerTab) => void;
  /** Changes tab: the file to show expanded. */
  file?: string | null;
  onClose: () => void;
  /** Opens an agent (people row, Conversation). */
  onOpenAgent?: (name: string) => void;
  /** Opens another task (a dep). Default: the drawer on that task. */
  onSelectTask?: (id: string) => void;
}

/** A testID-safe form of a path or line key. */
const tid = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "-");

const DIFF_BYTES = 256 * 1024;
const GATE_BYTES = 64 * 1024;

const PILL: Record<DrawerPillTone, { box: string; text: string }> = {
  amber: { box: "bg-tone-amber-bg", text: "text-tone-amber" },
  red: { box: "bg-tone-red-bg", text: "text-tone-red" },
  blue: { box: "bg-primary/20", text: "text-tone-blue" },
  violet: { box: "bg-tone-violet-bg", text: "text-tone-violet" },
  green: { box: "bg-tone-green/15", text: "text-tone-green" },
  neutral: { box: "bg-raised", text: "text-muted-foreground" },
};

function StatePill(props: { label: string; tone: DrawerPillTone; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.label} class={`h-[18px] flex-row items-center px-1.5 ${V3_RADIUS.row} ${PILL[props.tone].box}`}>
      <Text class={`font-sans text-[11px] leading-[14px] font-medium ${PILL[props.tone].text}`}>{props.label}</Text>
    </View>
  );
}

function Mono(props: { children: string; tone?: "faint" | "muted" | "text" | "strong" | "green" | "red" | "amber"; class?: string; testID?: string }) {
  const tone = () =>
    ({ faint: "text-faint", muted: "text-muted-foreground", text: "text-foreground", strong: "text-strong", green: "text-tone-green", red: "text-tone-red", amber: "text-tone-amber" })[props.tone ?? "text"];
  return <Text testID={props.testID} class={`font-mono text-[12px] leading-[18px] ${tone()} ${props.class ?? ""}`}>{props.children}</Text>;
}

/** The drawer's check states as the shared CheckStrip draws them (icons, v5 §5). */
const STRIP: Record<CheckState, StripState> = { done: "ok", active: "running", failed: "failed", todo: "pending" };


function Section(props: { title: string; children?: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-col gap-1.5">
      <Label size="xs" tone="faint">{props.title.toUpperCase()}</Label>
      {props.children}
    </View>
  );
}

function Empty(props: { text: string; testID?: string }) {
  return (
    <View testID={props.testID} class="items-center py-10">
      <Label tone="muted">{props.text}</Label>
    </View>
  );
}

/** The drawer itself: scrim + panel. Mount it over the Board (or use TaskDrawerHost). */
export function TaskDrawer(props: TaskDrawerProps) {
  const store = props.store;
  const localTab = signal<DrawerTab>(props.tab ?? (props.file ? "changes" : "overview"));
  const tab = (): DrawerTab => (props.onTab ? props.tab ?? "overview" : localTab());
  const selectTab = (t: DrawerTab) => (props.onTab ? props.onTab(t) : localTab.set(t));

  // ---- data, keyed by task id so a new id starts empty
  const diffText = signal<{ id: string; text?: string; error?: string } | null>(null);
  const gate = signal<{ id: string; log?: GateLog; error?: string } | null>(null);
  const memory = signal<{ id: string; key: string; notes: MemoryNote[] } | null>(null);
  const activity = signal<{ id: string; lines: ActivityLine[] }>({ id: "", lines: [] });
  const actionError = signal<string | null>(null);
  const busy = signal<string | null>(null);

  const summary = () => store.tasks().find((t) => t.id === props.id) ?? null;
  const detail = (): TaskDetail | null => {
    const d = store.taskDetail();
    const s = summary();
    return d && d.id === props.id ? { ...d, ...(s ?? {}) } : s;
  };
  const approval = (): Approval | null => store.reviewQueue()?.approvals.find((a) => a.task === props.id) ?? null;
  const state = () => drawerState(detail(), approval());
  const assignee = () => detail()?.assignee ?? null;
  const view = () => (assignee() ? store.agentView(assignee()!) : null);
  /** The assignee as people know it: a forgotten agent's id (a31) shows its last name, else "former agent". */
  const assigneeName = () => (assignee() ? store.agentName(assignee()!) : null);
  const files = (): DiffFile[] => {
    const d = diffText();
    return d && d.id === props.id && d.text ? parseUnifiedDiff(d.text) : [];
  };
  const totals = () => diffTotals(files());
  const comments = () => pendingComments(props.id);
  const canAct = () => store.canAct();

  async function loadDiff(id: string) {
    try {
      const text = await store.diff(id, DIFF_BYTES);
      if (props.id === id) diffText.set({ id, text });
    } catch (e) {
      if (props.id === id) diffText.set({ id, error: errorText(e) });
    }
  }
  async function loadGate(id: string) {
    try {
      const log = await store.gateLog(id, GATE_BYTES);
      if (props.id === id) gate.set({ id, log });
    } catch (e) {
      if (props.id === id) gate.set({ id, error: errorText(e) });
    }
  }
  async function loadMemory(id: string, key: string, paths: string[]) {
    const all: MemoryNote[] = [];
    const seen = new Set<string>();
    for (const p of paths.slice(0, 4)) {
      try {
        for (const n of memoryNotes(await store.memorySearch(undefined, p, 5))) {
          const k = n.id ?? n.title;
          if (!seen.has(k)) {
            seen.add(k);
            all.push(n);
          }
        }
      } catch {
        // memory is optional: show none
      }
    }
    if (props.id === id) memory.set({ id, key, notes: all });
  }

  effect(() => {
    const id = props.id;
    untracked(() => {
      diffText.set(null);
      gate.set(null);
      memory.set(null);
      actionError.set(null);
      store.openTask(id).catch(() => undefined);
      store.refreshReviewQueue().catch(() => undefined);
      void loadDiff(id);
      void loadGate(id);
      // The timeline: recent batches, then live ones; a ledger event on this task reloads the changes and the gate.
      activity.set({ id, lines: activityLines(id, store.recentEvents()) });
      const off = store.onEvents(
        (events, at) => {
          const lines = activityLines(id, [{ at, events }]);
          if (!lines.length) return;
          activity.set({ id, lines: [...(activity().id === id ? activity().lines : []), ...lines] });
          void loadDiff(id);
          void loadGate(id);
          store.refreshReviewQueue().catch(() => undefined);
        },
        { replay: false },
      );
      cleanup(off);
    });
  });
  // Memory for the task's paths, once the detail has them.
  effect(() => {
    const id = props.id;
    const paths = detail()?.paths ?? [];
    const key = paths.join("|");
    untracked(() => {
      if (memory()?.id === id && memory()!.key === key) return;
      if (paths.length) void loadMemory(id, key, paths);
      else memory.set({ id, key, notes: [] });
    });
  });
  // The assignee's scrollback is polled while Conversation shows.
  effect(() => {
    const a = assignee();
    if (tab() !== "conversation" || !a) return;
    const stop = untracked(() => store.watchTranscript(a));
    cleanup(stop);
  });

  // ---- actions
  async function run(name: string, fn: () => Promise<unknown>) {
    if (busy()) return;
    busy.set(name);
    actionError.set(null);
    try {
      await fn();
    } catch (e) {
      actionError.set(errorText(e));
    } finally {
      busy.set(null);
    }
  }
  const canReview = () => canAct() && state().review && approveRule(detail()?.status).canApprove;
  const approve = () => {
    if (!canReview()) return;
    const id = props.id;
    const cs = comments();
    const a = assignee();
    // Pending comments are feedback for the assignee: send them first (the task
    // is done after approval, so nothing else would reach its agent). With no
    // assignee the button says it discards them (approveLabel).
    void run("approve", async () => {
      if (cs.length && a) await store.prompt(a, commentsPrompt(id, cs));
      await store.reviewApprove(id, cs.length ? rejectReason(cs) : undefined);
      clearComments(id);
    });
  };
  const reject = () => {
    if (!canReview() || !comments().length) return;
    const id = props.id;
    const reason = rejectReason(comments());
    void run("reject", async () => {
      await store.reviewReject(id, reason);
      clearComments(id);
    });
  };
  const sendToAssignee = () => {
    const a = assignee();
    if (!canAct() || !a || !comments().length) return;
    const id = props.id;
    const text = commentsPrompt(id, comments());
    void run("send", async () => {
      await store.prompt(a, text);
      clearComments(id);
    });
  };
  const retry = () => {
    if (!canAct() || !state().failed) return;
    const id = props.id;
    void run("retry", () => store.taskRetry(id));
  };

  // ---- Changes: hover, focused line, the comment editor
  const collapsed = signal<Record<string, boolean>>({});
  const hovered = signal<string | null>(null);
  const focused = signal<{ file: string; line: DiffLine } | null>(null);
  const editing = signal<{ file: string; line: DiffLine } | null>(null);
  const draft = signal("");
  const isCollapsed = (f: DiffFile, i: number) => {
    const c = collapsed()[f.path];
    if (c !== undefined) return c;
    if (props.file) return f.path !== props.file;
    if (i < 0) return true; // memory files, under the fold
    return i > 0 && files().filter((x) => !isMemoryFile(x.path)).length > 3;
  };
  const startComment = (file: string, line: DiffLine) => {
    if (lineNo(line) == null) return;
    focused.set({ file, line });
    editing.set({ file, line });
    draft.set("");
  };
  const saveComment = () => {
    const e = editing();
    const text = draft().trim();
    if (!e || !text) return;
    addComment(props.id, { file: e.file, line: lineNo(e.line)!, removed: e.line.newNo == null, text });
    editing.set(null);
    draft.set("");
  };
  const commentsAt = (file: string, line: DiffLine) =>
    comments().filter((c) => c.file === file && c.line === lineNo(line) && !!c.removed === (line.newNo == null));

  // ---- keys (removed with the component)
  keymap.bind("escape", () => {
    if (editing()) editing.set(null);
    else props.onClose();
  });
  // ⌘⏎ in the comment editor saves the comment; it never approves mid-draft.
  // "always": the editor's Input has the focus while a draft is open.
  keymap.bind(
    "mod+enter",
    () => {
      if (editing()) saveComment();
      else approve();
    },
    { when: "always" },
  );
  keymap.bind("mod+shift+r", () => reject());
  keymap.bind("r", () => retry(), { when: "notEditing" });
  keymap.bind(
    "c",
    () => {
      const f = focused();
      if (tab() === "changes" && f) startComment(f.file, f.line);
    },
    { when: "notEditing" },
  );

  // ---------------------------------------------------------------- head
  const people = () => {
    // The author is whoever added the task (the lead); the worker is the assignee.
    const out = authorLine(taskAuthor(detail() ?? summary(), store.agents()), assigneeName());
    for (const l of approval()?.lanes ?? []) {
      if (l.approved) out.push(`${l.reviewer ?? l.lane} approved ${l.lane}`);
      else if (l.reviewer) out.push(`${l.reviewer} reviewing`);
      else {
        // review_list's reviewers: the one on this lane that holds this task is reviewing it.
        const r = store.reviewQueue()?.reviewers.find((x) => x.lane === l.lane && x.task === props.id);
        out.push(r ? `${r.name} reviewing` : `${l.lane} lane open`);
      }
    }
    return out.join(" · ");
  };
  const stats = () => {
    const parts: string[] = [];
    const c = shortCommit(approval()?.commit) ?? shortCommit(store.taskMeta(props.id).commit);
    if (c) parts.push(`commit ${c}`);
    if (totals().files) parts.push(`${totals().files} file${totals().files === 1 ? "" : "s"}`, `+${totals().additions} -${totals().deletions}`);
    if (totals().memory) parts.push(`${totals().memory} memory node${totals().memory === 1 ? "" : "s"}`);
    return parts.join(" · ");
  };

  const head = (
    <View testID="drawer-head" class="flex-col gap-2 px-5 pt-4">
      <View class="flex-row items-center gap-2">
        <Mono testID="drawer-id" tone="muted">{props.id}</Mono>
        <StatePill testID="drawer-state" label={state().label} tone={state().tone} />
        <View class="flex-1" />
        <If when={assignee() && props.onOpenAgent}>
          <BaseButton
            testID="drawer-popout"
            accessibilityLabel={`Open ${assigneeName()}'s workspace`}
            onPress={() => props.onOpenAgent?.(assignee()!)}
            class={`h-6 w-6 items-center justify-center ${V3_RADIUS.row} hover:bg-raised`}
          >
            <Icon name="external-link" size={14} />
          </BaseButton>
        </If>
        <BaseButton testID="drawer-close" accessibilityLabel="Close" onPress={() => props.onClose()} class={`h-6 w-6 items-center justify-center ${V3_RADIUS.row} hover:bg-raised`}>
          <Icon name="x" size={14} />
        </BaseButton>
      </View>
      <Label testID="drawer-title" size="xl" tone="strong">{detail()?.title ?? props.id}</Label>
      <View class="flex-row flex-wrap items-center gap-2">
        <If when={assignee()}>
          <BaseButton testID="drawer-assignee" accessibilityLabel={assigneeName()!} onPress={() => props.onOpenAgent?.(assignee()!)} class="flex-row items-center">
            <HarnessIcon harness={view()?.harness ?? null} name={assigneeName()!} />
          </BaseButton>
        </If>
        <If when={people()}>
          <Label testID="drawer-people" size="sm" tone="muted">{people()}</Label>
        </If>
        <If when={stats()}>
          <Mono testID="drawer-stats" tone="faint">{stats()}</Mono>
        </If>
      </View>
      <View testID="drawer-checks">
        <CheckStrip testID="drawer-check" steps={checkStrip(detail()?.status).map((c) => ({ id: c.id, label: c.label, state: STRIP[c.state] }))} />
      </View>
      <View testID="drawer-tabs" class="mt-1 flex-row gap-5 border-b border-hairline">
        <Each of={DRAWER_TABS} key={(t) => t.id}>
          {(t) => (
            <BaseButton
              testID={`drawer-tab-${t().id}`}
              accessibilityLabel={t().label}
              accessibilityState={{ selected: tab() === t().id }}
              onPress={() => selectTab(t().id)}
              class={`flex-row items-center gap-1 pb-2 ${tab() === t().id ? "border-b-2 border-tone-blue" : ""}`}
            >
              <Label size="md" medium tone={tab() === t().id ? "strong" : "muted"}>{t().label}</Label>
              <If when={t().id === "changes" && totals().files > 0}>
                <Label size="sm" tone="faint">{String(totals().files)}</Label>
              </If>
            </BaseButton>
          )}
        </Each>
      </View>
    </View>
  );

  // ---------------------------------------------------------------- tabs
  const overview = (
    <View testID="drawer-overview" class="flex-col gap-5">
      <If when={detail()?.goal}>
        <Section title="Goal">
          <Label testID="drawer-goal">{detail()!.goal!}</Label>
        </Section>
      </If>
      <If when={detail()?.accept}>
        <Section title="Acceptance">
          <View class={`bg-surface px-3 py-2 ${V3_RADIUS.row}`}>
            <Mono testID="drawer-accept">{detail()!.accept!}</Mono>
          </View>
        </Section>
      </If>
      <If when={detail()?.deps?.length}>
        <Section title="Deps">
          <View class="flex-row flex-wrap gap-1">
            <Each of={detail()!.deps ?? []}>
              {(d) => (
                <ActionButton
                  testID={`drawer-dep-${d()}`}
                  label={`↳ ${d()}`}
                  kind="neutral"
                  size="sm"
                  onPress={() => (props.onSelectTask ? props.onSelectTask(d()) : openTaskDrawer(d()))}
                />
              )}
            </Each>
          </View>
        </Section>
      </If>
      <If when={leaseRows(detail(), store.board()?.leases ?? []).length}>
        <Section title="Leases" testID="drawer-leases">
          <Each of={leaseRows(detail(), store.board()?.leases ?? [])}>
            {(l) => (
              <View class="flex-row items-center gap-2">
                <Mono>{l().glob}</Mono>
                <If when={l().holder}>
                  <Label size="sm" tone="faint">{l().holder!}</Label>
                </If>
              </View>
            )}
          </Each>
        </Section>
      </If>
      <If when={taskNote(detail())}>
        <Section title={taskNote(detail())!.by ? `Note · ${taskNote(detail())!.by}` : "Note"} testID="drawer-note">
          <Label testID="drawer-note-text">{taskNote(detail())!.text}</Label>
        </Section>
      </If>
      <Section title="Memory learned" testID="drawer-memory">
        <If when={memory()?.id === props.id && memory()!.notes.length} else={<Label size="sm" tone="faint">{memory()?.id === props.id ? "Nothing recorded for these paths." : "Loading…"}</Label>}>
          <Each of={memory()?.notes ?? []}>
            {(n) => (
              <View class={`flex-col gap-0.5 bg-surface px-3 py-2 ${V3_RADIUS.row}`}>
                <View class="flex-row items-center gap-2">
                  <If when={n().kind}>
                    <StatePill label={n().kind!} tone="neutral" />
                  </If>
                  <Label size="md" medium tone="strong" class="flex-1">{n().title}</Label>
                </View>
                <If when={n().body}>
                  <Label size="sm" tone="muted">{n().body}</Label>
                </If>
              </View>
            )}
          </Each>
        </If>
      </Section>
    </View>
  );

  /** Only the part of the assignee's session about this task (BB-15). */
  const convo = () => taskConversation(assignee() ? store.transcript(assignee()!) : [], props.id);
  const transcript = (): TranscriptItem[] => convo().items;
  const conversation = (
    <View testID="drawer-conversation" class="flex-col gap-2">
      <If when={assignee()} else={<Empty testID="drawer-conversation-empty" text="No assignee: nothing to show." />}>
        <If when={transcript().length} else={<Empty testID="drawer-conversation-empty" text={view()?.pane ? `Loading ${assigneeName()}'s conversation…` : `${assigneeName()} has no pane.`} />}>
          <If when={!convo().found}>
            <Label testID="drawer-conversation-whole" size="sm" tone="faint">{`${assigneeName()}'s scrollback does not reach back to the claim of ${props.id}: showing the whole session.`}</Label>
          </If>
          <Each of={transcript()}>{(it) => <TranscriptRow item={it()} />}</Each>
        </If>
        <View class="flex-row">
          <ActionButton testID="drawer-open-agent" label={`Open ${assigneeName()}`} trailing="›" kind="ghost" size="sm" onPress={() => props.onOpenAgent?.(assignee()!)} />
        </View>
      </If>
    </View>
  );

  const lineRow = (file: DiffFile, line: DiffLine) => {
    const key = lineKey(file.path, line);
    // Red / green per line (v6 F15): a light tint and a 2 px bar, so context lines stay plain
    // and a new file reads as added lines, not one solid block.
    const bg = line.kind === "add" ? "bg-tone-green/15" : line.kind === "del" ? "bg-tone-red/15" : "";
    const bar = line.kind === "add" ? "bg-tone-green" : line.kind === "del" ? "bg-tone-red" : "";
    const sign = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
    const isFocused = () => focused()?.file === file.path && focused()!.line === line;
    return (
      <View class="flex-col">
        <View
          testID={`diff-line-${tid(key)}`}
          onMouseEnter={() => hovered.set(key)}
          onMouseLeave={() => hovered() === key && hovered.set(null)}
          onPress={() => focused.set({ file: file.path, line })}
          class={`min-h-5 flex-row items-center ${bg} ${isFocused() ? "bg-selection" : ""}`}
        >
          <View testID={bar ? `diff-bar-${line.kind}-${tid(key)}` : undefined} class={`w-0.5 self-stretch ${bar}`} />
          <Mono tone="faint" class="w-10 pr-2 text-right">{String(lineNo(line) ?? "")}</Mono>
          <Mono tone={line.kind === "add" ? "green" : line.kind === "del" ? "red" : "faint"} class="w-4">{sign}</Mono>
          <Mono class="flex-1">{line.text}</Mono>
          <If when={canAct() && (hovered() === key || isFocused()) && editing()?.line !== line}>
            <BaseButton
              testID={`diff-comment-${tid(key)}`}
              accessibilityLabel="+ comment"
              onPress={() => startComment(file.path, line)}
              class={`mr-2 h-[18px] flex-row items-center gap-1 bg-tone-blue px-1.5 ${V3_RADIUS.row}`}
            >
              <Icon name="message-square" size={12} color="on-tone" />
              <Text class="font-sans text-[11px] leading-[14px] font-medium text-on-tone">comment</Text>
            </BaseButton>
          </If>
        </View>
        <Each of={commentsAt(file.path, line)} key={(c) => c.id}>
          {(c) => (
            <View testID={`drawer-comment-${c().id}`} class={`mx-3 my-1.5 flex-col gap-1 border border-tone-amber/60 bg-surface px-3 py-2 ${V3_RADIUS.row}`}>
              <View class="flex-row items-center gap-2">
                <Label size="sm" medium tone="strong">You</Label>
                <Label size="sm" tone="faint" class="flex-1">{`on line ${c().line} · pending`}</Label>
                <BaseButton testID={`drawer-comment-remove-${c().id}`} accessibilityLabel="Remove comment" onPress={() => removeComment(props.id, c().id)}>
                  <Label size="sm" tone="faint">Remove</Label>
                </BaseButton>
              </View>
              <Label>{c().text}</Label>
            </View>
          )}
        </Each>
        <If when={editing()?.file === file.path && editing()!.line === line}>
          <View testID="drawer-comment-editor" class={`mx-3 my-1.5 flex-col gap-2 border border-tone-blue bg-surface px-3 py-2 ${V3_RADIUS.row}`}>
            <Input
              testID="drawer-comment-input"
              class="font-sans text-[13px] leading-[18px] text-foreground"
              placeholder={`Comment on line ${lineNo(line)}…`}
              autoFocus
              value={draft()}
              onChange={(e) => draft.set(e.value)}
              onSubmit={() => saveComment()}
            />
            <View class="flex-row justify-end gap-2">
              <ActionButton testID="drawer-comment-cancel" label="Cancel" kind="ghost" size="sm" onPress={() => editing.set(null)} />
              <ActionButton testID="drawer-comment-save" label="Add comment" kind="primary" size="sm" disabled={!draft().trim()} onPress={() => saveComment()} />
            </View>
          </View>
        </If>
      </View>
    );
  };

  const fileBlock = (f: () => DiffFile, i: () => number) => {
    const n = () => comments().filter((c) => c.file === f().path).length;
    return (
      <View testID={`drawer-file-${tid(f().path)}`} ref={(r) => (fileRefs[f().path] = r)} class={`flex-col overflow-hidden bg-surface ${V3_RADIUS.row}`}>
        <BaseButton
          testID={`drawer-file-head-${tid(f().path)}`}
          accessibilityLabel={f().path}
          onPress={() => collapsed.set({ ...collapsed(), [f().path]: !isCollapsed(f(), i()) })}
          class="h-8 flex-row items-center gap-2 px-3 hover:bg-raised"
        >
          <Icon name={isCollapsed(f(), i()) ? "chevron" : "chevron-down"} size={12} />
          <Mono tone="strong" class="flex-1">{f().from ? `${f().from} → ${f().path}` : f().path}</Mono>
          <If when={f().status !== "modified"}>
            <StatePill testID={`drawer-file-status-${tid(f().path)}`} label={f().status === "added" ? "new" : "deleted"} tone={f().status === "added" ? "green" : "red"} />
          </If>
          <If when={f().additions}>
            <Mono tone="green">{`+${f().additions}`}</Mono>
          </If>
          <If when={f().deletions}>
            <Mono tone="red">{`-${f().deletions}`}</Mono>
          </If>
          <If when={n()}>
            <Label size="sm" tone="amber">{`${n()} comment${n() === 1 ? "" : "s"}`}</Label>
          </If>
        </BaseButton>
        <If when={!isCollapsed(f(), i())}>
          <View class="flex-col bg-background py-1">
            <If when={!f().binary} else={<Label size="sm" tone="faint" class="px-3">Binary file</Label>}>
              <Each of={f().lines}>
                {(l) =>
                  l().kind === "hunk" || l().kind === "note" ? (
                    <Mono tone="faint" class="px-3 py-0.5">{l().text}</Mono>
                  ) : (
                    lineRow(f(), l())
                  )
                }
              </Each>
            </If>
          </View>
        </If>
      </View>
    );
  };
  const codeFiles = () => files().filter((f) => !isMemoryFile(f.path));
  const memoryFiles = () => files().filter((f) => isMemoryFile(f.path));
  const memoryOpen = signal(false);
  /** The file blocks by path, to scroll one into view from the file list. */
  const fileRefs: Record<string, ViewRef | undefined> = {};
  /** File list → expand the file and scroll to it. */
  const jumpTo = (path: string) => {
    collapsed.set({ ...collapsed(), [path]: false });
    queueMicrotask(() => fileRefs[path]?.reveal({ vertical: "start" }));
  };
  const setAll = (c: boolean) => collapsed.set(Object.fromEntries(codeFiles().map((f) => [f.path, c])));
  const fileList = (
    <View testID="drawer-file-list" class={`flex-col bg-surface py-1 ${V3_RADIUS.row}`}>
      <View class="h-7 flex-row items-center gap-2 px-3">
        <Label size="xs" tone="faint" class="flex-1">{`${codeFiles().length} FILES`}</Label>
        <BaseButton testID="drawer-expand-all" accessibilityLabel="Expand all" onPress={() => setAll(false)}>
          <Label size="sm" tone="muted">Expand all</Label>
        </BaseButton>
        <BaseButton testID="drawer-collapse-all" accessibilityLabel="Collapse all" onPress={() => setAll(true)}>
          <Label size="sm" tone="muted">Collapse all</Label>
        </BaseButton>
      </View>
      <Each of={codeFiles()} key={(f) => f.path}>
        {(f) => (
          <BaseButton
            testID={`drawer-jump-${tid(f().path)}`}
            accessibilityLabel={`Jump to ${f().path}`}
            onPress={() => jumpTo(f().path)}
            class="h-6 flex-row items-center gap-2 px-3 hover:bg-raised"
          >
            <Icon name={f().status === "added" ? "file-plus" : f().status === "deleted" ? "x" : "file-pen"} size={12} tone={f().status === "added" ? "green" : f().status === "deleted" ? "red" : undefined} />
            <Mono class="flex-1">{f().path}</Mono>
            <If when={f().additions}>
              <Mono tone="green">{`+${f().additions}`}</Mono>
            </If>
            <If when={f().deletions}>
              <Mono tone="red">{`-${f().deletions}`}</Mono>
            </If>
          </BaseButton>
        )}
      </Each>
    </View>
  );
  const rule = () => approveRule(detail()?.status);

  const changes = (
    <View testID="drawer-changes" class="flex-col gap-3">
      <If when={diffText()?.id === props.id} else={<Empty text="Loading changes…" />}>
        <If when={!diffText()!.error} else={<Label testID="drawer-changes-error" tone="red">{diffText()!.error!}</Label>}>
          <If when={files().length} else={<Empty testID="drawer-changes-empty" text="No changes." />}>
            <If when={rule().note}>
              <View testID="drawer-approve-note" class="flex-row items-center gap-1.5">
                <Icon name="info" size={14} />
                <Label size="sm" tone="muted" class="flex-1">{rule().note!}</Label>
              </View>
            </If>
            <If when={codeFiles().length > 1}>{fileList}</If>
            <Each of={codeFiles()} key={(f) => f.path}>
              {(f, i) => fileBlock(f, i)}
            </Each>
            <If when={memoryFiles().length}>
              <BaseButton
                testID="drawer-memory-fold"
                accessibilityLabel={`Memory (${memoryFiles().length})`}
                onPress={() => memoryOpen.set(!memoryOpen())}
                class={`h-8 flex-row items-center gap-2 bg-surface px-3 hover:bg-raised ${V3_RADIUS.row}`}
              >
                <Icon name={memoryOpen() ? "chevron-down" : "chevron"} size={12} />
                <Label size="md" medium tone="muted" class="flex-1">{`Memory (${memoryFiles().length})`}</Label>
                <Mono tone="faint">.jonggrang/memory</Mono>
              </BaseButton>
              <If when={memoryOpen()}>
                <Each of={memoryFiles()} key={(f) => f.path}>
                  {(f) => fileBlock(f, () => -1)}
                </Each>
              </If>
            </If>
          </If>
        </If>
      </If>
    </View>
  );

  const gateView = (
    <View testID="drawer-gate" class="flex-col gap-2">
      <If when={detail()?.accept}>
        <Mono tone="muted">{`$ ${detail()!.accept!}`}</Mono>
      </If>
      <If when={state().failed && canAct()}>
        <View class="flex-row items-center gap-2">
          <ActionButton testID="drawer-retry" label="Retry gate" icon="refresh" keyHint="R" kind="primary" size="sm" busy={busy() === "retry"} onPress={() => retry()} />
        </View>
      </If>
      <If when={gate()?.id === props.id} else={<Empty text="Loading the gate log…" />}>
        <If when={gate()!.log} else={<Empty testID="drawer-gate-empty" text={gateEmptyText(gate()!.error, detail()?.status, detail()?.gate?.passed)} />}>
          <If when={gate()!.log!.truncated}>
            <Label size="sm" tone="faint">{`Showing the end of ${gate()!.log!.path}`}</Label>
          </If>
          <View class={`flex-col bg-background py-2 ${V3_RADIUS.row}`}>
            <Each of={gateLines(gate()!.log!.text)}>
              {(l, i) => (
                <View testID={l().fail ? `gate-fail-${i()}` : undefined} class={`px-3 ${l().fail ? "bg-tone-red-bg" : ""}`}>
                  <Mono tone={l().fail ? "red" : "text"}>{l().text || " "}</Mono>
                </View>
              )}
            </Each>
          </View>
        </If>
      </If>
    </View>
  );

  /** The host's history of the task (claim, gate, commit: BB-16), then the live events. */
  const activityAll = (): ActivityLine[] => {
    const live = activity().id === props.id ? activity().lines : [];
    const meta = store.taskMeta(props.id);
    const history = historyLines({ ...meta, claimedBy: meta.claimedBy ? store.agentName(meta.claimedBy) : null }, detail()?.gate, live.length ? Math.min(...live.map((l) => l.at)) : null);
    return [...history, ...live];
  };
  const activityEmpty = () =>
    (detail()?.status ?? "queued") === "queued" ? "Nothing yet: the task has not been claimed." : "The host keeps no history for this task, and no event came since the app connected.";
  const activityView = (
    <View testID="drawer-activity" class="flex-col gap-1">
      <If when={activityAll().length} else={<Empty testID="drawer-activity-empty" text={activityEmpty()} />}>
        <Each of={activityAll()}>
          {(l) => (
            <View class="flex-row items-center gap-3 py-1">
              <Mono tone="faint" class="w-12">{clock(l().at)}</Mono>
              <Label>{l().text}</Label>
            </View>
          )}
        </Each>
      </If>
    </View>
  );

  // ---------------------------------------------------------------- footer
  const n = () => comments().length;
  const approveLabel = () =>
    !n() ? "Approve" : assignee() ? `Send ${n()} & approve` : `Approve and discard ${n()} comment${n() === 1 ? "" : "s"}`;
  const footer = (
    <View testID="drawer-footer" class="h-14 flex-row items-center gap-2 border-t border-hairline px-5">
      <If when={n()} else={<Label testID="drawer-comment-hint" size="sm" tone="faint" class="flex-1">{tab() === "changes" ? "Hover a changed line to comment" : ""}</Label>}>
        <StatePill testID="drawer-pending" label={`${n()} pending comment${n() === 1 ? "" : "s"}`} tone="amber" />
        <Label size="sm" tone="muted" class="flex-1">sent as one batch</Label>
      </If>
      <If when={assignee()}>
        <ActionButton testID="drawer-send" label={`Send to ${assigneeName()}`} icon="send" kind="neutral" disabled={!n()} busy={busy() === "send"} onPress={() => sendToAssignee()} />
      </If>
      <If when={state().review && rule().canApprove}>
        <ActionButton testID="drawer-reject" label="Reject with comments" keyHint={shortcutLabel("mod+shift+r")} kind="danger" disabled={!n()} busy={busy() === "reject"} onPress={() => reject()} />
        <ActionButton testID="drawer-approve" label={approveLabel()} icon="check" keyHint={shortcutLabel("mod+enter")} kind="primary" busy={busy() === "approve"} onPress={() => approve()} />
      </If>
    </View>
  );

  return (
    <View testID="task-drawer" class="absolute inset-0 flex-row">
      <View testID="drawer-scrim" onPress={() => props.onClose()} class="flex-1 bg-crust/60" />
      <View testID="drawer-panel" class="w-[800px] max-w-full flex-col border-l border-hairline bg-background">
        {head}
        <Scroll class="flex-1">
          <View class="flex-col px-5 py-4">
            <If when={tab() === "overview"}>{overview}</If>
            <If when={tab() === "conversation"}>{conversation}</If>
            <If when={tab() === "changes"}>{changes}</If>
            <If when={tab() === "gate"}>{gateView}</If>
            <If when={tab() === "activity"}>{activityView}</If>
          </View>
        </Scroll>
        <If when={actionError()}>
          <View class="flex-row items-center gap-1.5 px-5 pb-1">
            <Icon name="circle-x" size={14} tone="red" />
            <Label testID="drawer-error" size="sm" tone="red">{actionError()!}</Label>
          </View>
        </If>
        <If when={canAct() && (state().review || n() > 0)}>{footer}</If>
      </View>
    </View>
  );
}

/** One transcript item as a plain row (until the agent workspace's cards are shared). */
function TranscriptRow(props: { item: TranscriptItem }) {
  const it = props.item;
  switch (it.type) {
    case "user": {
      // A prompt jonggrang typed (kickoff, a nudge, a hook): one faint line, as the agent page shows it.
      const sys = systemPrompt(it.text);
      if (sys) {
        const first = sys.text.split("\n").find((l) => l.trim())?.trim() ?? "";
        return (
          <View testID="drawer-tx-system" class="flex-row items-center gap-1.5">
            <Label size="sm" tone="muted">{`${sys.from ?? "jonggrang"} · ${sys.title}`}</Label>
            <Label size="sm" tone="faint" class="flex-1 line-clamp-1">{first}</Label>
          </View>
        );
      }
      return (
        <View class="flex-row justify-end">
          <View class={`max-w-[80%] bg-raised px-3 py-2 ${V3_RADIUS.card}`}>
            <Label tone="strong">{stripPasted(it.text)}</Label>
          </View>
        </View>
      );
    }
    case "assistant":
      return <Label>{it.text}</Label>;
    case "tool": {
      const meta = [
        it.lines != null ? `${it.lines} lines` : null,
        it.added != null || it.removed != null ? `+${it.added ?? 0} −${it.removed ?? 0}` : null,
        it.exit_code != null ? `exit ${it.exit_code}` : null,
        it.elapsed ?? null,
      ]
        .filter(Boolean)
        .join(" · ");
      const failed = it.ok === false || (it.exit_code != null && it.exit_code !== 0);
      return (
        <View class={`min-h-[34px] flex-row items-center gap-2 px-3 ${V3_RADIUS.row} ${failed ? "bg-tone-red-bg" : "bg-surface"}`}>
          <Label size="md" medium tone={failed ? "red" : "strong"}>{it.name}</Label>
          <Mono tone="muted" class="flex-1">{it.target ?? ""}</Mono>
          <Mono tone="faint">{meta}</Mono>
        </View>
      );
    }
    case "status":
    case "activity":
      return <Label size="sm" tone="faint">{it.text}</Label>;
    default:
      return <Mono tone="muted">{it.text}</Mono>;
  }
}

export interface TaskDrawerHostProps {
  store: Store;
  shell: ShellApi;
}

/** Draws the drawer while `openTaskDrawer(id)` has opened it. Mount once over the main area. */
export function TaskDrawerHost(props: TaskDrawerHostProps) {
  return (
    <If when={taskDrawerState()}>
      <TaskDrawer
        store={props.store}
        id={taskDrawerState()!.id}
        tab={taskDrawerState()!.tab}
        onTab={setDrawerTab}
        file={taskDrawerState()!.file}
        onClose={closeTaskDrawer}
        onOpenAgent={(name) => {
          closeTaskDrawer();
          props.shell.open({ kind: "agent", name });
        }}
      />
    </If>
  );
}

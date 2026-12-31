// Board screen (docs/design/README.md §5.3 desktop, §6.3 mobile; screens.md §3):
// progress and counts, tasks grouped by status with deps and leases, agents,
// reviews, leases and a log of what changed since the screen opened. Live via
// the store (ledger events re-fetch team_status). Actions go through confirm
// dialogs; read-only mode hides them.
import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { Agent, Store } from "../../store";
import {
  Badge,
  resolveAgentStatus,
  BOARD_STATUS,
  ConfirmDialog,
  type ConfirmSpec,
  BottomSheet,
  Button,
  ContextMeter,
  EmptyState,
  harnessTone,
  IconButton,
  Mono,
  SegmentedControl,
  StatusGlyph,
  TaskGlyph,
  TaskRow,
  TASK_STATUS,
  TEXT_SIZE,
} from "../../ui";
import type { ScreenProps } from "../types";
import * as A from "./actions";
import { counts, diffBoards, groupTasks, laneLine, LOG_MAX, progress, reviewRows, taskStatus, type GroupId, type LogEntry } from "./model";
import { TaskDetail } from "./TaskDetail";


type Section = "tasks" | "agents" | "reviews" | "leases" | "log";

/** Board: the project's tasks, agents and approvals (§5.3, §6.3). */
export function BoardScreen(props: ScreenProps) {
  const store = props.store;
  const section = signal<Section>("tasks");
  const query = signal("");
  const selected = signal<string | null>(null);
  const dialog = signal<ConfirmSpec | null>(null);
  const open = signal<Record<string, boolean>>({});
  const log = signal<LogEntry[]>([]);
  let seq = 0;

  // App-side log: diff each board snapshot against the previous one.
  let prev = untracked(() => store.board());
  effect(() => {
    const next = store.board();
    const lines = diffBoards(prev, next);
    prev = next;
    if (lines.length) {
      untracked(() => log.set([...lines.reverse().map((l) => ({ ...l, seq: ++seq })), ...log()].slice(0, LOG_MAX)));
    }
  });

  // Show the board's project: scope it when the screen is for another project.
  effect(() => {
    const want = props.item.kind === "view" ? props.item.project ?? null : null;
    if (want && untracked(() => store.currentProject()) !== want && untracked(() => store.online())) {
      void store.setProject(want);
    }
  });
  cleanup(() => store.openTask(null).catch(() => undefined));

  const mobile = () => props.shell.layout() === "mobile";
  const project = () => store.currentProject() ?? store.conn().project ?? projectName(store) ?? "project";
  const groups = () => groupTasks(store.board(), query());
  const isOpen = (id: GroupId, collapsed: boolean) => open()[id] ?? !collapsed;
  const run = (spec: ConfirmSpec) => dialog.set(spec);
  const openAgent = (name: string) =>
    props.shell.open({ kind: "agent", name, project: store.currentProject(), machine: store.conn().machine });
  const taskOf = (agent: string) =>
    store.tasks().find((t) => t.assignee === agent && t.status !== "done" && t.status !== "cancelled")?.id ?? null;
  const prog = () => progress(store.tasks());
  /** The review queue from review_list (0.48), else the older approval list. */
  const reviews = () => reviewRows(store.reviewQueue(), store.reviews());
  const reviewers = () => store.reviewQueue()?.reviewers ?? [];

  const segments = () => [
    { id: "tasks", label: "Tasks", badge: store.tasks().length },
    { id: "agents", label: "Agents", badge: store.agents().length },
    { id: "reviews", label: "Reviews", badge: reviews().length, badgeTone: reviews().length ? ("review" as const) : ("muted" as const) },
    { id: "leases", label: "Leases" },
    { id: "log", label: "Log" },
  ];

  // ------------------------------------------------------------ header

  const header = (
    <View testID="board-header" class="flex-col gap-2 border-b border-border px-3 py-2">
      <View class="flex-row flex-wrap items-center gap-3">
        <Text testID="board-title" class={`font-mono ${TEXT_SIZE.lg} font-semibold text-foreground`}>
          {mobile() ? project() : `Board · ${project()}`}
        </Text>
        <View testID="board-progress" class="flex-row items-center gap-2" accessibilityLabel={`${prog().done} of ${prog().total} done`}>
          <View class="h-2 w-24 flex-row overflow-hidden rounded-full bg-surface1">
            <View class="h-full bg-status-ok" style={{ width: `${prog().total ? Math.round((prog().done / prog().total) * 100) : 0}%` }} />
          </View>
          <Mono testID="board-progress-text" size="xs" tone="subtext">{`${prog().done}/${prog().total}`}</Mono>
        </View>
        <If when={!mobile()}>
          <View testID="board-counts" class="flex-row gap-2">
            <Each of={counts(store.tasks())}>
              {(c) => <Mono size="xs" tone={TASK_STATUS[c().status].tone}>{`${TASK_STATUS[c().status].glyph}${c().n}`}</Mono>}
            </Each>
          </View>
        </If>
        <View class="flex-1" />
        <If when={store.mode() === "read-only"}>
          <Badge testID="board-readonly" label="read-only" tone="warn" />
        </If>
        <If when={store.canAct()}>
          <Button testID="board-add-task" label="＋ Task" variant="primary" size={mobile() ? "md" : "sm"} onPress={() => run(A.addTask(store))} />
        </If>
      </View>
      <View class="flex-row flex-wrap items-center gap-2">
        <SegmentedControl
          testID="board-section"
          label="Board section"
          size={mobile() ? "lg" : "md"}
          segments={segments()}
          value={section()}
          onChange={(id) => section.set(id as Section)}
        />
        <If when={section() === "tasks"}>
          <Input
            testID="board-filter"
            value={query()}
            placeholder="⌕ Filter id, title, agent, path"
            accessibilityLabel="Filter tasks"
            onChange={(e) => query.set(e.value)}
            class={`h-7 w-56 rounded-sm border border-input bg-background px-2 font-mono ${TEXT_SIZE.xs} text-foreground`}
          />
        </If>
      </View>
      <If when={store.lastError()}>
        <View testID="board-error" class="flex-row items-center gap-2">
          <Mono size="xs" tone="error" class="flex-1" truncate>{`✖ ${store.lastError()}`}</Mono>
          <IconButton icon="✕" label="Dismiss error" size="sm" onPress={() => store.clearError()} />
        </View>
      </If>
    </View>
  );

  // ------------------------------------------------------------ tasks

  const taskList = (
    <Scroll testID="board-tasks" class="flex-1">
      <If
        when={groups().length > 0}
        else={<EmptyState testID="board-empty" glyph="▦" title={query() ? "No matching tasks" : "No tasks yet"} message={query() ? "Clear the filter to see every task." : "Add a task to get the team started."} />}
      >
        <Each of={groups()}>
          {(g) => (
            <View testID={`board-group-${g().spec.id}`} class="flex-col">
              <Button
                testID={`board-group-${g().spec.id}-toggle`}
                label={`${isOpen(g().spec.id, g().spec.collapsed) ? "▾" : "▸"} ${g().spec.label} · ${g().items.length}`}
                variant="ghost"
                size={mobile() ? "md" : "sm"}
                onPress={() => open.set({ ...open(), [g().spec.id]: !isOpen(g().spec.id, g().spec.collapsed) })}
              />
              <If when={isOpen(g().spec.id, g().spec.collapsed)}>
                <Each of={g().items}>
                  {(it) => (
                    <TaskRow
                      testID={`board-task-${it().task.id}`}
                      id={it().task.id}
                      title={it().task.title}
                      status={it().status}
                      assignee={it().task.assignee ?? undefined}
                      prefix={leasePrefix(store, it().task.id)}
                      deps={(it().task.deps ?? []).map((id) => ({ id, status: depStatus(store, id) }))}
                      selected={selected() === it().task.id}
                      chevron={mobile()}
                      onPress={() => selected.set(it().task.id)}
                    />
                  )}
                </Each>
              </If>
            </View>
          )}
        </Each>
      </If>
    </Scroll>
  );

  // ------------------------------------------------------------ agents

  /** One status per agent (tokens.md §6): the pane's program status merged with team_status. */
  const statusOf = (a: Agent) => resolveAgentStatus(store.panes().find((p) => p.agent?.name === a.name)?.agent?.status, a.status);

  const agentRow = (a: () => Agent) => {
    const st = () => statusOf(a());
    return (
      <View testID={`board-agent-${a().name}`} class="flex-row flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <StatusGlyph status={st()} variant="board" />
        <Button testID={`board-agent-${a().name}-open`} label={a().name} variant="ghost" size="sm" onPress={() => openAgent(a().name)} />
        <If when={a().kind}>
          <Badge label={a().kind!} tone={harnessTone(a().kind!)} />
        </If>
        <If when={a().role}>
          <Mono size="xs" tone="muted">{a().role!}</Mono>
        </If>
        <Mono size="xs" tone={BOARD_STATUS[st()].tone}>{a().status && resolveAgentStatus(a().status) === st() ? a().status! : BOARD_STATUS[st()].label}</Mono>
        <If when={taskOf(a().name)}>
          <Mono size="xs" tone="subtext">{`→ ${taskOf(a().name)}`}</Mono>
        </If>
        <View class="flex-1" />
        <If when={a().context_used != null}>
          <ContextMeter used={a().context_used!} />
        </If>
        <If when={store.canAct()}>
          <Button testID={`board-agent-${a().name}-prompt`} label="Prompt…" variant="ghost" size="sm" onPress={() => run(A.promptAgent(store, a().name))} />
          <Button testID={`board-agent-${a().name}-restart`} label="Restart" variant="ghost" size="sm" onPress={() => run(A.restartAgent(store, a().name))} />
          <Button testID={`board-agent-${a().name}-stop`} label="Stop…" variant="ghost" size="sm" onPress={() => run(A.stopAgent(store, a().name, taskOf(a().name)))} />
        </If>
      </View>
    );
  };

  const agentList = (
    <Scroll testID="board-agents" class="flex-1">
      <If when={store.canAct()}>
        <View class="flex-row justify-end px-3 py-2">
          <Button testID="board-add-agent" label="＋ Agent" variant="outline" size={mobile() ? "md" : "sm"} onPress={() => run(A.addAgent(store))} />
        </View>
      </If>
      <If when={store.agents().length > 0} else={<EmptyState glyph="○" title="No agents" message="Start the team or add an agent." />}>
        <Each of={store.agents()}>{(a) => agentRow(a)}</Each>
      </If>
    </Scroll>
  );

  /** Desktop agents strip under the task list (README §5.3). */
  const agentStrip = (
    <View testID="board-agent-strip" class="flex-row flex-wrap items-center gap-3 border-t border-border px-3 py-1.5">
      <Mono size="xs" tone="muted">AGENTS</Mono>
      <Each of={store.agents()}>
        {(a) => (
          <Button
            testID={`board-chip-${a().name}`}
            label={`${BOARD_STATUS[statusOf(a())].glyph} ${a().name} ${a().kind ?? ""} ${a().context_used != null ? `${Math.round(a().context_used! * 100)}%` : ""}`.trim()}
            variant="ghost"
            size="sm"
            onPress={() => openAgent(a().name)}
          />
        )}
      </Each>
      <View class="flex-1" />
      <If when={store.canAct()}>
        <Button testID="board-strip-add-agent" label="＋ Agent" variant="outline" size="sm" onPress={() => run(A.addAgent(store))} />
      </If>
    </View>
  );

  // ------------------------------------------------------------ reviews, leases, log

  const reviewList = (
    <Scroll testID="board-reviews" class="flex-1">
      <If when={reviews().length > 0} else={<EmptyState glyph="◇" title="Nothing to review" message="Tasks awaiting approval show here." />}>
        <Each of={reviews()} key={(r) => r.id}>
          {(t) => (
            <View testID={`board-review-${t().id}`} class="flex-row flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <TaskGlyph status="approval" />
              <Button label={t().id} variant="ghost" size="sm" onPress={() => { section.set("tasks"); selected.set(t().id); }} />
              <Mono truncate class="flex-1">{t().title}</Mono>
              <If when={t().assignee}>
                <Mono size="xs" tone="agent">{t().assignee!}</Mono>
              </If>
              <Each of={t().lanes} key={(l) => l.lane}>
                {(l) => (
                  <Mono testID={`board-review-${t().id}-lane-${l().lane}`} size="xs" tone={l().approved ? "ok" : "review"}>{laneLine(l())}</Mono>
                )}
              </Each>
              <If when={store.canAct()}>
                <Button testID={`board-review-${t().id}-reject`} label="Reject…" variant="outline" size={mobile() ? "md" : "sm"} onPress={() => run(A.rejectTask(store, t().id))} />
                <Button testID={`board-review-${t().id}-approve`} label="Approve" variant="primary" size={mobile() ? "md" : "sm"} onPress={() => run(A.approveTask(store, t().id))} />
              </If>
            </View>
          )}
        </Each>
      </If>
      <If when={reviewers().length > 0}>
        <View testID="board-reviewers" class="gap-1 px-3 py-2">
          <Mono size="xs" tone="subtext" bold>REVIEWERS</Mono>
          <Each of={reviewers()} key={(r) => r.id}>
            {(r) => (
              <View testID={`board-reviewer-${r().name}`} class="min-h-6 flex-row items-center gap-2">
                <StatusGlyph status={resolveAgentStatus(null, r().status)} />
                <Mono size="xs" tone="agent">{r().name}</Mono>
                <Mono size="xs" tone="muted">{`lane ${r().lane}`}</Mono>
                <Mono size="xs" tone="subtext" class="flex-1" truncate>{r().task ?? ""}</Mono>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Scroll>
  );

  const leaseList = (
    <Scroll testID="board-leases" class="flex-1">
      <If when={(store.board()?.leases ?? []).length > 0} else={<EmptyState glyph="⚿" title="No leases" message="Files leased by running tasks show here." />}>
        <Each of={store.board()?.leases ?? []}>
          {(l) => (
            <View testID={`board-lease-${l().glob}`} class="flex-row items-center gap-2 border-b border-border px-3 py-1.5">
              <Mono truncate class="flex-1">{l().glob}</Mono>
              <If when={l().task}>
                <Button label={l().task!} variant="ghost" size="sm" onPress={() => { section.set("tasks"); selected.set(l().task!); }} />
              </If>
              <Mono size="xs" tone="agent">{l().holder ?? "—"}</Mono>
            </View>
          )}
        </Each>
      </If>
    </Scroll>
  );

  const logList = (
    <Scroll testID="board-log" class="flex-1">
      <Mono size="xs" tone="muted" class="px-3 py-1">Changes seen since this board opened (the host has no event history call).</Mono>
      <If when={log().length > 0} else={<EmptyState glyph="⟳" title="No changes yet" message="Task, agent and lease changes appear here as they happen." />}>
        <Each of={log()}>
          {(e) => (
            <View testID="board-log-line" class="flex-row items-center gap-2 px-3 py-0.5">
              <Mono size="xs" tone={e().status ? TASK_STATUS[e().status!].tone : "muted"}>{e().status ? TASK_STATUS[e().status!].glyph : "·"}</Mono>
              <Mono size="xs" class="flex-1">{e().text}</Mono>
            </View>
          )}
        </Each>
      </If>
    </Scroll>
  );

  // ------------------------------------------------------------ layout

  const detail = (touch: boolean) => (
    <TaskDetail
      store={store}
      id={selected()!}
      touch={touch}
      onAction={run}
      onOpenAgent={openAgent}
      onSelectTask={(id) => selected.set(id)}
    />
  );

  const body = () => {
    switch (section()) {
      case "agents":
        return agentList;
      case "reviews":
        return reviewList;
      case "leases":
        return leaseList;
      case "log":
        return logList;
      default:
        return taskList;
    }
  };

  return (
    <View testID="screen-board" class="flex-1 flex-col bg-background">
      <If
        when={store.board() !== null || store.online()}
        else={<EmptyState testID="board-offline" glyph="▦" title="Board" message="Connect to a machine to see its project's board." />}
      >
        {header}
        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">{body()}</View>
          <If when={!mobile() && section() === "tasks" && selected() !== null}>
            <View testID="board-detail-pane" class="w-80 flex-col gap-2 border-l border-border p-3">
              <View class="flex-row items-center">
                <Mono size="xs" tone="muted" class="flex-1">TASK</Mono>
                <IconButton testID="board-detail-close" icon="✕" label="Close task detail" size="sm" onPress={() => selected.set(null)} />
              </View>
              {detail(false)}
            </View>
          </If>
        </View>
        <If when={!mobile() && section() === "tasks"}>{agentStrip}</If>
        <If when={mobile()}>
          <BottomSheet testID="board-detail-sheet" open={selected() !== null} onClose={() => selected.set(null)} title={selected() ?? ""} detents={[{ fraction: 0.6 }, "large"] as any}>
            <If when={selected() !== null}>{detail(true)}</If>
          </BottomSheet>
        </If>
      </If>
      <ConfirmDialog testID="board-dialog" spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

/** `lease:<glob>` when a task holds a lease, shown in `warn` before the title. */
function leasePrefix(store: Store, id: string): string | undefined {
  const l = (store.board()?.leases ?? []).filter((x) => x.task === id);
  if (!l.length) return undefined;
  return l.length === 1 ? `⚿${l[0].glob}` : `⚿${l.length}`;
}

function depStatus(store: Store, id: string) {
  const t = store.tasks().find((x) => x.id === id);
  return t ? taskStatus(t, store.tasks()) : "queued";
}

function projectName(store: Store): string | null {
  const path = store.board()?.project;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? null;
}

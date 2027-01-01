// Board list (phone; docs/design/README.md §6.3, screens.md §3; desktop uses Kanban.tsx):
// progress and counts, tasks grouped by status with deps and leases, agents,
// reviews, leases and a log of what changed since the screen opened. Live via
// the store (ledger events re-fetch team_status). Actions go through confirm
// dialogs; read-only mode hides them.
import { cleanup, effect, Scroll, signal, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { Agent, Store } from "../../store";
import {
  ActionButton,
  BOARD_STATUS,
  CardSheet,
  ConfirmDialog,
  type ConfirmSpec,
  HarnessIcon,
  InsetCard,
  Label,
  Pill,
  resolveAgentStatus,
  StatusIndicator,
  TabChip,
  TASK_STATUS,
  type TaskStatus,
  v3Dimmed,
  v3Status,
} from "../../ui";
import type { ScreenProps } from "../types";
import * as A from "./actions";
import { boardAgentStatus, counts, diffBoards, groupTasks, laneLine, LOG_MAX, progress, reviewRows, taskSince, taskStatus, type GroupId, type LogEntry } from "./model";
import { TaskDetail } from "./TaskDetail";
import { BoardTrustBanner } from "./trust";
import { ago } from "../machines/rows";
import { Code, Empty, GROUP_TITLE, Segments, TaskMark, TONE_DOT } from "./v3";


type Section = "tasks" | "agents" | "reviews" | "leases" | "log";

/** Board: the project's tasks, agents and approvals (§5.3, §6.3). */
export function BoardListScreen(props: ScreenProps) {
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
    { id: "tasks", label: "Tasks", count: store.tasks().length },
    { id: "agents", label: "Agents", count: store.agents().length },
    { id: "reviews", label: "Reviews", count: reviews().length },
    { id: "leases", label: "Leases" },
    { id: "log", label: "Log" },
  ];

  // ------------------------------------------------------------ header

  const pct = () => (prog().total ? Math.round((prog().done / prog().total) * 100) : 0);
  const countLine = () =>
    counts(store.tasks())
      .filter((c) => c.n > 0)
      .map((c) => `${c.n} ${TASK_STATUS[c.status].label}`)
      .join(" · ");

  const header = (
    <View testID="board-header" class="flex-col gap-2 px-4 pb-2 pt-3">
      <View class="flex-row flex-wrap items-center gap-3">
        <Label testID="board-title" size={mobile() ? "xl" : "lg"} tone="strong">
          {mobile() ? project() : `Board · ${project()}`}
        </Label>
        <View testID="board-progress" class="flex-row items-center gap-2" accessibilityLabel={`${prog().done} of ${prog().total} done`}>
          <View class="h-1.5 w-24 flex-row overflow-hidden rounded-full bg-raised">
            <View class="h-full bg-tone-green" style={{ width: `${pct()}%` }} />
          </View>
          <Label testID="board-progress-text" size="sm" tone="muted">{`${prog().done}/${prog().total}`}</Label>
        </View>
        <If when={!mobile()}>
          <Label testID="board-counts" size="sm" tone="faint">{countLine()}</Label>
        </If>
        <View class="flex-1" />
        <If when={store.mode() === "read-only"}>
          <Pill testID="board-readonly" label="Read-only" />
        </If>
        <If when={store.canAct()}>
          <ActionButton testID="board-add-task" label="New task" kind="primary" size="md" onPress={() => run(A.addTask(store))} />
        </If>
      </View>
      <View class="flex-row flex-wrap items-center gap-2">
        <Segments testID="board-section" items={segments()} value={section()} touch={mobile()} onChange={(id) => section.set(id as Section)} />
        <If when={section() === "tasks"}>
          <Input
            testID="board-filter"
            value={query()}
            placeholder="Filter by id, title, agent or path"
            accessibilityLabel="Filter tasks"
            onChange={(e) => query.set(e.value)}
            class="h-7 w-60 rounded-[6px] bg-surface px-2 font-sans text-[13px] text-foreground"
          />
        </If>
      </View>
    </View>
  );

  // ------------------------------------------------------------ tasks

  /** Muted second line of a task row: assignee · leased glob · after deps (or "deps done"). */
  const taskMeta = (t: { id: string; assignee?: string | null; deps?: string[] | null }) => {
    const all = t.deps ?? [];
    const deps = all.filter((id) => depStatus(store, id) !== "done");
    const depLine = deps.length ? `after ${deps.join(", ")}` : all.length ? `${all.length === 1 ? "dep" : "deps"} done` : "";
    return [t.assignee ?? "", leasePrefix(store, t.id) ?? "", depLine].filter(Boolean).join(" · ");
  };
  /** The assignee's team_status entry. */
  const assigneeOf = (t: { assignee?: string | null }) => (t.assignee ? store.agents().find((a) => a.name === t.assignee) : undefined);
  /** Age of a task row: the task's own timestamp when the host sends one, else its assignee's last activity. */
  const taskAge = (t: { assignee?: string | null; [k: string]: unknown }) => ago(taskSince(t, assigneeOf(t)));

  const taskList = (
    <Scroll testID="board-tasks" class="flex-1 px-3">
      <If
        when={groups().length > 0}
        else={<Empty testID="board-empty" title={query() ? "No matching tasks" : "No tasks yet"} message={query() ? "Clear the filter to see every task." : "Add a task to get the team started."} />}
      >
        <Each of={groups()}>
          {(g) => (
            <View testID={`board-group-${g().spec.id}`} class="flex-col gap-1.5 pb-4">
              <View
                testID={`board-group-${g().spec.id}-toggle`}
                role="button"
                accessibilityLabel={`${GROUP_TITLE[g().spec.id]} ${g().items.length}`}
                onPress={() => open.set({ ...open(), [g().spec.id]: !isOpen(g().spec.id, g().spec.collapsed) })}
                class={`flex-row items-center gap-2 px-1 ${mobile() ? "h-9" : "h-6"}`}
              >
                <Label tone="muted" medium>{GROUP_TITLE[g().spec.id]}</Label>
                <Label size="sm" tone="faint">{String(g().items.length)}</Label>
                <View class="flex-1" />
                <Label size="sm" tone="faint">{isOpen(g().spec.id, g().spec.collapsed) ? "Hide" : "Show"}</Label>
              </View>
              <If when={isOpen(g().spec.id, g().spec.collapsed)}>
                <InsetCard>
                  <Each of={g().items}>
                    {(it) => (
                      <View
                        testID={`board-task-${it().task.id}`}
                        role="button"
                        accessibilityLabel={`${it().task.id} ${it().task.title}`}
                        onPress={() => selected.set(it().task.id)}
                        class={`flex-row items-center gap-3 px-3 ${mobile() ? "min-h-14 py-2" : "min-h-11 py-1.5"} ${selected() === it().task.id ? "bg-raised" : "hover:bg-raised"} ${it().status === "done" || it().status === "cancelled" ? "opacity-60" : ""}`}
                      >
                        <View class="w-5 items-center">
                          <If when={it().task.assignee}>
                            <HarnessIcon
                              testID={`board-task-${it().task.id}-avatar`}
                              harness={String(assigneeOf(it().task)?.harness ?? assigneeOf(it().task)?.kind ?? "") || undefined}
                              name={it().task.assignee!}
                              size={20}
                            />
                          </If>
                        </View>
                        <View class="flex-1 flex-col">
                          <View class="flex-row items-center gap-2">
                            <Label testID={`board-task-${it().task.id}-title`} tone="strong" medium truncate>{it().task.title || it().task.id}</Label>
                            <Code tone="faint" truncate>{it().task.id}</Code>
                          </View>
                          <If when={taskMeta(it().task)}>
                            <Label testID={`board-task-${it().task.id}-meta`} size="sm" tone="muted" truncate>{taskMeta(it().task)}</Label>
                          </If>
                        </View>
                        <TaskMark testID={`board-task-${it().task.id}-mark`} status={it().status} />
                        <If when={taskAge(it().task)}>
                          <Label testID={`board-task-${it().task.id}-age`} class="w-7 text-right" size="sm" tone="faint">{taskAge(it().task)}</Label>
                        </If>
                        <If when={mobile()}>
                          <Label tone="faint">›</Label>
                        </If>
                      </View>
                    )}
                  </Each>
                </InsetCard>
              </If>
            </View>
          )}
        </Each>
      </If>
    </Scroll>
  );

  // ------------------------------------------------------------ agents

  /** One status per agent (tokens.md §0.4): the pane's program status merged with team_status. */
  const statusOf = (a: Agent) => boardAgentStatus(store.panes(), a);
  /** The host's word when it agrees with the resolved status (`stopped`), else the table's label. */
  const statusWord = (a: Agent) => (a.status && resolveAgentStatus(a.status) === statusOf(a) ? a.status : BOARD_STATUS[statusOf(a)].label);

  const agentRow = (a: () => Agent) => {
    const st = () => v3Status(statusOf(a()));
    return (
      <View testID={`board-agent-${a().name}`} class={`flex-row flex-wrap items-center gap-2 px-3 py-1.5 ${v3Dimmed(st()) ? "opacity-60" : ""}`}>
        <HarnessIcon harness={a().kind ?? "agent"} />
        <View testID={`board-agent-${a().name}-open`} role="button" accessibilityLabel={a().name} onPress={() => openAgent(a().name)}>
          <Label tone="strong" medium>{a().name}</Label>
        </View>
        <If when={a().role}>
          <Label size="sm" tone="faint">{a().role!}</Label>
        </If>
        <If when={taskOf(a().name)}>
          <Code tone="muted">{taskOf(a().name)!}</Code>
        </If>
        <StatusIndicator status={st()} showIdle={false} />
        <Label size="sm" tone="muted">{statusWord(a())}</Label>
        <View class="flex-1" />
        <If when={a().context_used != null}>
          <Label size="sm" tone={a().context_used! >= 0.85 ? "amber" : "faint"}>{`${Math.round(a().context_used! * 100)}% context`}</Label>
        </If>
        <If when={store.canAct()}>
          <ActionButton testID={`board-agent-${a().name}-prompt`} label="Prompt…" kind="ghost" size="sm" onPress={() => run(A.promptAgent(store, a().name))} />
          <ActionButton testID={`board-agent-${a().name}-restart`} label="Restart" kind="ghost" size="sm" onPress={() => run(A.restartAgent(store, a().name))} />
          <ActionButton testID={`board-agent-${a().name}-stop`} label="Stop…" kind="danger" size="sm" onPress={() => run(A.stopAgent(store, a().name, taskOf(a().name)))} />
        </If>
      </View>
    );
  };

  const agentList = (
    <Scroll testID="board-agents" class="flex-1 px-3">
      <If when={store.canAct()}>
        <View class="flex-row justify-end pb-2">
          <ActionButton testID="board-add-agent" label="Add agent" kind="neutral" size={mobile() ? "lg" : "sm"} onPress={() => run(A.addAgent(store))} />
        </View>
      </If>
      <If when={store.agents().length > 0} else={<Empty title="No agents" message="Start the team or add an agent." />}>
        <InsetCard>
          <Each of={store.agents()}>{(a) => agentRow(a)}</Each>
        </InsetCard>
      </If>
    </Scroll>
  );

  /** Desktop agents strip under the task list (README §5.3): tab chips, no border box. */
  const agentStrip = (
    <View testID="board-agent-strip" class="flex-row flex-wrap items-center gap-1 border-t border-hairline px-3 py-1.5">
      <Label size="xs" tone="faint" class="pr-1">AGENTS</Label>
      <Each of={store.agents()}>
        {(a) => (
          <TabChip testID={`board-chip-${a().name}`} label={a().name} harness={a().kind ?? undefined} status={v3Status(statusOf(a()))} onPress={() => openAgent(a().name)} />
        )}
      </Each>
      <View class="flex-1" />
      <If when={store.canAct()}>
        <ActionButton testID="board-strip-add-agent" label="Add agent" kind="ghost" size="sm" onPress={() => run(A.addAgent(store))} />
      </If>
    </View>
  );

  // ------------------------------------------------------------ reviews, leases, log

  const goTask = (id: string) => {
    section.set("tasks");
    selected.set(id);
  };

  const reviewList = (
    <Scroll testID="board-reviews" class="flex-1 px-3">
      <If when={reviews().length > 0} else={<Empty title="Nothing to review" message="Tasks awaiting approval show here." />}>
        <InsetCard>
          <Each of={reviews()} key={(r) => r.id}>
            {(t) => (
              <View testID={`board-review-${t().id}`} class="flex-row flex-wrap items-center gap-2 px-3 py-2">
                <View role="button" accessibilityLabel={t().id} onPress={() => goTask(t().id)}>
                  <Code tone="faint">{t().id}</Code>
                </View>
                <Label class="flex-1" tone="strong" medium truncate>{t().title}</Label>
                <If when={t().assignee}>
                  <Label size="sm" tone="muted">{t().assignee!}</Label>
                </If>
                <Each of={t().lanes} key={(l) => l.lane}>
                  {(l) => <Pill testID={`board-review-${t().id}-lane-${l().lane}`} label={laneLine(l())} tone={l().approved ? "blue" : "neutral"} />}
                </Each>
                <If when={store.canAct()}>
                  <ActionButton testID={`board-review-${t().id}-reject`} label="Reject…" kind="neutral" size={mobile() ? "lg" : "sm"} onPress={() => run(A.rejectTask(store, t().id))} />
                  <ActionButton testID={`board-review-${t().id}-approve`} label="Approve" kind="primary" size={mobile() ? "lg" : "sm"} onPress={() => run(A.approveTask(store, t().id))} />
                </If>
              </View>
            )}
          </Each>
        </InsetCard>
      </If>
      <If when={reviewers().length > 0}>
        <View testID="board-reviewers" class="gap-1 px-1 py-3">
          <Label size="xs" tone="faint">REVIEWERS</Label>
          <Each of={reviewers()} key={(r) => r.id}>
            {(r) => (
              <View testID={`board-reviewer-${r().name}`} class="min-h-7 flex-row items-center gap-2">
                <Label tone="strong" medium>{r().name}</Label>
                <StatusIndicator status={v3Status(resolveAgentStatus(null, r().status))} showIdle={false} />
                <Label size="sm" tone="muted">{`${r().lane} lane`}</Label>
                <Code tone="faint" class="flex-1" truncate>{r().task ?? ""}</Code>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Scroll>
  );

  const leaseList = (
    <Scroll testID="board-leases" class="flex-1 px-3">
      <If when={(store.board()?.leases ?? []).length > 0} else={<Empty title="No leases" message="Files leased by running tasks show here." />}>
        <InsetCard>
          <Each of={store.board()?.leases ?? []}>
            {(l) => (
              <View testID={`board-lease-${l().glob}`} class="min-h-9 flex-row items-center gap-3 px-3">
                <Code class="flex-1" truncate>{l().glob}</Code>
                <If when={l().task}>
                  <View role="button" accessibilityLabel={l().task!} onPress={() => goTask(l().task!)}>
                    <Code tone="muted">{l().task!}</Code>
                  </View>
                </If>
                <Label size="sm" tone="faint">{l().holder ?? "—"}</Label>
              </View>
            )}
          </Each>
        </InsetCard>
      </If>
    </Scroll>
  );

  const logList = (
    <Scroll testID="board-log" class="flex-1 px-3">
      <Label size="sm" tone="faint" class="px-1 pb-2">Changes seen since this board opened (the host has no event history call).</Label>
      <If when={log().length > 0} else={<Empty title="No changes yet" message="Task, agent and lease changes appear here as they happen." />}>
        <Each of={log()}>
          {(e) => (
            <View testID="board-log-line" class="min-h-6 flex-row items-center gap-3 px-1">
              <View class={`h-[6px] w-[6px] rounded-full ${e().status ? TONE_DOT[TASK_STATUS[e().status!].tone] : "bg-faint"}`} />
              <Label class="flex-1">{e().text}</Label>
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
        else={<Empty testID="board-offline" title="Board" message="Connect to a machine to see its project's board." />}
      >
        {header}
        <BoardTrustBanner store={store} class="flex-col px-3 pt-2" />
        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">{body()}</View>
          <If when={!mobile() && section() === "tasks" && selected() !== null}>
            <View testID="board-detail-pane" class="w-80 flex-col gap-2 bg-surface p-3">
              <View class="flex-row items-center">
                <Label size="xs" tone="faint" class="flex-1">TASK</Label>
                <ActionButton testID="board-detail-close" label="Close" kind="ghost" size="sm" onPress={() => selected.set(null)} />
              </View>
              {detail(false)}
            </View>
          </If>
        </View>
        <If when={!mobile() && section() === "tasks"}>{agentStrip}</If>
        <If when={mobile()}>
          <CardSheet testID="board-detail-sheet" open={selected() !== null} onClose={() => selected.set(null)} title={selected() ?? ""} detents={[{ fraction: 0.6 }, "large"] as any}>
            <If when={selected() !== null}>{detail(true)}</If>
          </CardSheet>
        </If>
      </If>
      <ConfirmDialog testID="board-dialog" spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

/** The glob a task leases (or "N leases"), shown in the row meta. */
function leasePrefix(store: Store, id: string): string | undefined {
  const l = (store.board()?.leases ?? []).filter((x) => x.task === id);
  if (!l.length) return undefined;
  return l.length === 1 ? l[0].glob : `${l.length} leases`;
}

function depStatus(store: Store, id: string): TaskStatus {
  const t = store.tasks().find((x) => x.id === id);
  return t ? taskStatus(t, store.tasks()) : "queued";
}

function projectName(store: Store): string | null {
  const path = store.board()?.project;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? null;
}

// v4 kanban board (design/v4-SPEC.md §3.3, 04-board-kanban.png) and the empty
// board (§3.6, 08-empty-board.png). Columns follow jonggrang's task status; cards
// are never dragged. New work goes to the lead as a prompt (store.newTask); the
// header's New task is the full task_add form. Read-only mode hides every action.
import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { AgentView, Store } from "../../store";
import { ActionButton, ConfirmDialog, type ConfirmSpec, HarnessIcon, Label, Menu, Pill, StatusIndicator } from "../../ui";
import type { ScreenProps } from "../types";
import * as A from "./actions";
import {
  COLUMNS,
  assigneesOf,
  type BoardFilter,
  type Card,
  columnsOf,
  type Gate,
  gateOf,
  footMeta,
  headerLine,
  mineIds,
  NO_FILTER,
  openDeps,
  REVIEW_NOTE,
  SUGGESTIONS,
} from "./kanbanModel";
import { TaskDetail } from "./TaskDetail";
import { Code, Empty } from "./v3";

export interface KanbanProps extends ScreenProps {
  /** Opens a task (the v4 task drawer). Without it the board shows TaskDetail in a side pane. */
  onOpenTask?: (id: string) => void;
  /** The task the drawer shows (blue card border) when `onOpenTask` is given. */
  openTaskId?: () => string | null;
}

const ALL = "\u0000all";
const UNASSIGNED = "\u0000none";

/** The v4 kanban board (desktop and tablet). */
export function KanbanBoard(props: KanbanProps) {
  const store = props.store;
  const filter = signal<BoardFilter>(NO_FILTER);
  const showOlder = signal(false);
  const selected = signal<string | null>(null);
  const dialog = signal<ConfirmSpec | null>(null);

  // Show the board's project: scope it when the screen is for another project.
  effect(() => {
    const want = props.item.kind === "view" ? (props.item.project ?? null) : null;
    if (want && untracked(() => store.currentProject()) !== want && untracked(() => store.online())) {
      void store.setProject(want);
    }
  });
  cleanup(() => store.openTask(null).catch(() => undefined));

  const tasks = () => store.board()?.tasks ?? [];
  const views = () => store.agentViews() as AgentView[];
  const project = () => store.currentProject() ?? store.conn().project ?? "project";
  const filtered = () => {
    const f = filter();
    return f.query.trim() !== "" || f.assignee !== null || f.needsYou || f.mine;
  };
  const columns = () =>
    columnsOf({
      tasks: tasks(),
      leases: store.board()?.leases ?? [],
      views: views(),
      reviewQueue: store.reviewQueue(),
      userLanes: store.userLanes(),
      filter: filter(),
      showOlder: showOlder(),
    });
  const emptyBoard = () => tasks().filter((t) => t.status !== "cancelled").length === 0;
  const needsYouCount = () => {
    const all = columnsOf({ tasks: tasks(), leases: [], views: views(), reviewQueue: store.reviewQueue(), userLanes: store.userLanes(), filter: { ...NO_FILTER, needsYou: true }, showOlder: true });
    return all.reduce((n, c) => n + c.cards.length, 0);
  };
  const mineCount = () => mineIds(store.reviewQueue(), store.userLanes()).size;
  const setFilter = (patch: Partial<BoardFilter>) => filter.set({ ...filter(), ...patch });
  const current = () => (props.onOpenTask ? (props.openTaskId?.() ?? null) : selected());
  const openTask = (id: string) => (props.onOpenTask ? props.onOpenTask(id) : selected.set(selected() === id ? null : id));
  const openAgent = (name: string) => props.shell.open({ kind: "agent", name, project: store.currentProject(), machine: store.conn().machine });
  const run = (spec: ConfirmSpec) => dialog.set(spec);

  // ------------------------------------------------------------ header

  const assigneeItems = () => [
    { id: ALL, label: "All", checked: filter().assignee === null },
    { id: UNASSIGNED, label: "Unassigned", checked: filter().assignee === "" },
    ...assigneesOf(tasks()).map((a) => ({ id: a, label: store.agentName(a), checked: filter().assignee === a })),
  ];
  const assigneeLabel = () => {
    const a = filter().assignee;
    return `Assignee: ${a === null ? "all" : a === "" ? "unassigned" : store.agentName(a)}`;
  };

  const header = (
    <View testID="board-header" class="flex-row flex-wrap items-center gap-2 border-b border-hairline px-4 py-2.5">
      <Label testID="board-title" size="lg" tone="strong" medium>Board</Label>
      <Label testID="board-summary" size="sm" tone="muted">{headerLine(project(), tasks(), views())}</Label>
      <View class="flex-1" />
      <If when={store.mode() === "read-only"}>
        <Pill testID="board-readonly" label="Read-only" />
      </If>
      <Input
        testID="board-filter"
        value={filter().query}
        placeholder="Filter tasks"
        accessibilityLabel="Filter tasks"
        onChange={(e) => setFilter({ query: e.value })}
        class="h-7 w-56 rounded-[6px] bg-surface px-2 font-sans text-[13px] text-foreground"
      />
      <Menu
        testID="board-assignee"
        trigger={<ActionButton testID="board-assignee-button" label={assigneeLabel()} kind="neutral" size="sm" />}
        items={assigneeItems()}
        onSelect={(id) => setFilter({ assignee: id === ALL ? null : id === UNASSIGNED ? "" : id })}
      />
      <If when={needsYouCount() > 0 || filter().needsYou}>
        <ActionButton
          testID="board-needs-you"
          label={`Needs you · ${needsYouCount()}`}
          kind={filter().needsYou ? "attention" : "neutral"}
          size="sm"
          onPress={() => setFilter({ needsYou: !filter().needsYou })}
        />
      </If>
      <ActionButton
        testID="board-mine"
        label={mineCount() > 0 ? `Mine · ${mineCount()}` : "Mine"}
        kind={filter().mine ? "primary" : "neutral"}
        size="sm"
        onPress={() => setFilter({ mine: !filter().mine })}
      />
      <If when={store.canAct()}>
        <ActionButton testID="board-add-task" label="+ New task" kind="primary" size="sm" onPress={() => run(A.addTask(store))} />
      </If>
    </View>
  );

  // ------------------------------------------------------------ cards

  const card = (c: () => Card) => {
    const id = () => c().task.id;
    const border = () =>
      current() === id() ? "border-tone-blue" : c().state === "needs-you" ? "border-tone-amber" : c().state === "failed" ? "border-tone-red" : "border-transparent";
    const menuItems = () => [
      ...(c().task.status === "review" || c().task.status === "blocked" ? [{ id: "retry", label: "Retry" }] : []),
      ...(c().task.status !== "done" ? [{ id: "cancel", label: "Cancel…", destructive: true }] : []),
    ];
    return (
      <View
        testID={`board-card-${id()}`}
        role="button"
        accessibilityLabel={`${id()} ${c().task.title}`}
        onPress={() => openTask(id())}
        class={`flex-col gap-1.5 rounded-[8px] border bg-surface px-3 py-2.5 hover:bg-raised ${border()}`}
      >
        <View class="flex-row items-center gap-2">
          <Code tone="faint" class="flex-1" truncate>{id()}</Code>
          <If when={gateOf(c().task)}>
            <GateMark testID={`board-card-${id()}-gate`} gate={gateOf(c().task)!} />
          </If>
          <If when={store.canAct() && menuItems().length > 0}>
            <Menu
              testID={`board-card-${id()}-menu`}
              trigger={<ActionButton testID={`board-card-${id()}-menu-button`} label="⋯" kind="ghost" size="sm" />}
              items={menuItems()}
              onSelect={(m) => run(m === "retry" ? A.retryTask(store, id()) : A.cancelTask(store, id()))}
            />
          </If>
        </View>
        <Label testID={`board-card-${id()}-title`} tone="strong" medium>{c().task.title || id()}</Label>
        <Each of={openDeps(c().task, tasks())}>
          {(d) => <Label size="sm" tone="faint">{`↳ after ${d()}`}</Label>}
        </Each>
        <View testID={`board-card-${id()}-foot`} class="flex-row items-center gap-1.5">
          <If when={c().task.assignee} else={<Label size="sm" tone="faint">unassigned</Label>}>
            <HarnessIcon harness={c().assignee?.harness || undefined} name={store.agentName(c().task.assignee!)} size={16} />
            <Label testID={`board-card-${id()}-assignee`} size="sm" tone="muted" truncate>{store.agentName(c().task.assignee!)}</Label>
            <CardStatus testID={`board-card-${id()}-status`} state={c().state} />
          </If>
          <View class="flex-1" />
          <If when={footMeta(c().task)}>
            <Code testID={`board-card-${id()}-meta`} tone="faint">{footMeta(c().task)!}</Code>
          </If>
        </View>
      </View>
    );
  };

  // ------------------------------------------------------------ new task box (top of Queued)

  const draft = signal("");
  const draftError = signal<string | null>(null);
  const sending = signal(false);
  const addDraft = async () => {
    const text = draft().trim();
    if (!text || sending()) return;
    sending.set(true);
    draftError.set(null);
    try {
      await store.newTask(text);
      draft.set("");
    } catch (e) {
      draftError.set(e instanceof Error ? e.message : String(e));
    } finally {
      sending.set(false);
    }
  };

  const newTaskBox = (
    <View testID="board-newtask" class="flex-col gap-2 rounded-[8px] border border-hairline bg-surface px-3 py-2.5">
      <Input
        testID="board-newtask-input"
        value={draft()}
        placeholder="New task for the lead…"
        accessibilityLabel="New task for the lead"
        submitBehavior="submit"
        onChange={(e) => draft.set(e.value)}
        onSubmit={() => void addDraft()}
        class="h-6 bg-surface font-sans text-[13px] text-strong"
      />
      <View class="flex-row items-center gap-2">
        <Label size="sm" tone="faint" class="flex-1">{store.leadAgent() ? "The lead plans it" : "No lead agent: use New task"}</Label>
        <ActionButton
          testID="board-newtask-add"
          label="Add"
          trailing="⏎"
          kind="primary"
          size="sm"
          busy={sending()}
          disabled={!draft().trim() || !store.leadAgent()}
          onPress={() => void addDraft()}
        />
      </View>
      <If when={draftError()}>
        <Label testID="board-newtask-error" size="sm" tone="red">{draftError()!}</Label>
      </If>
    </View>
  );

  // ------------------------------------------------------------ empty board box (§3.6)

  const goal = signal("");
  const goalSent = signal(false);
  const goalError = signal<string | null>(null);
  const sendGoal = async () => {
    const text = goal().trim();
    if (!text || sending()) return;
    sending.set(true);
    goalError.set(null);
    try {
      await store.newTask(text);
      goal.set("");
      goalSent.set(true);
    } catch (e) {
      goalError.set(e instanceof Error ? e.message : String(e));
    } finally {
      sending.set(false);
    }
  };

  const startBox = (
    <View class="flex-1 items-center justify-center px-4 py-8">
      <View testID="board-start" class="w-full max-w-[640px] flex-col gap-3 rounded-[12px] bg-surface p-5">
        <View class="flex-row items-start gap-3">
          <HarnessIcon harness={store.leadAgent()?.kind ?? undefined} name={store.leadAgent()?.name ?? "lead"} size={16} />
          <View class="flex-1 flex-col gap-0.5">
            <Label testID="board-start-title" size="lg" tone="strong" medium>What should the team build?</Label>
            <Label size="sm" tone="muted">Tell the lead the goal. It splits it into tasks with paths, gates and order, and they show up in Queued.</Label>
          </View>
        </View>
        <If
          when={store.canAct()}
          else={<Label testID="board-start-readonly" size="sm" tone="faint">This device is read-only: the host's user plans the work.</Label>}
        >
          <View class="flex-col gap-2 rounded-[8px] border border-hairline bg-background p-3">
            <Input
              testID="board-start-goal"
              value={goal()}
              multiline
              placeholder="Add passwordless login with magic links. Keep the password flow working, and cover both with tests."
              accessibilityLabel="Goal for the lead"
              onChange={(e) => {
                goal.set(e.value);
                goalSent.set(false);
              }}
              class="min-h-12 bg-background font-sans text-[13px] text-strong"
            />
            <View class="flex-row items-center gap-2">
              <View class="h-[18px] flex-row items-center gap-1 rounded-[4px] bg-raised px-1.5">
                <Label size="xs" tone="faint">to</Label>
                <Label size="xs" tone="text">{`@${store.leadAgent()?.name ?? "lead"}`}</Label>
              </View>
              <Label size="xs" tone="faint">@file works</Label>
              <View class="flex-1" />
              <ActionButton
                testID="board-start-send"
                label="Send to lead"
                trailing="⏎"
                kind="primary"
                size="sm"
                busy={sending()}
                disabled={!goal().trim() || !store.leadAgent()}
                onPress={() => void sendGoal()}
              />
            </View>
          </View>
          <If when={!store.leadAgent()}>
            <Label testID="board-start-nolead" size="sm" tone="amber">No lead agent on this team: add one, or use New task.</Label>
          </If>
          <If when={goalSent()}>
            <Label testID="board-start-sent" size="sm" tone="green">Sent to the lead. Its tasks show up in Queued.</Label>
          </If>
          <If when={goalError()}>
            <Label testID="board-start-error" size="sm" tone="red">{goalError()!}</Label>
          </If>
          <Label size="xs" tone="faint" class="pt-1">OR START FROM</Label>
          <Each of={SUGGESTIONS} key={(s) => s.id}>
            {(s) => (
              <View
                testID={`board-start-suggest-${s().id}`}
                role="button"
                accessibilityLabel={s().title}
                onPress={() => {
                  goal.set(s().prompt);
                  goalSent.set(false);
                }}
                class="flex-row items-center gap-3 rounded-[8px] bg-raised/50 px-3 py-2 hover:bg-raised"
              >
                <View class="flex-1 flex-col">
                  <Label tone="strong" medium>{s().title}</Label>
                  <Label size="sm" tone="muted">{s().sub}</Label>
                </View>
                <Label tone="faint">→</Label>
              </View>
            )}
          </Each>
          <Label size="sm" tone="faint" class="pt-1">Prefer to write tasks yourself? Use New task. You can also talk to the lead any time from its agent view.</Label>
        </If>
      </View>
    </View>
  );

  // ------------------------------------------------------------ loading

  // Before the project's first team_status: quiet placeholder columns, never the
  // empty-project onboarding (a relaunch would flash "No lead agent" otherwise).
  const skeleton = (
    <View testID="board-loading" accessibilityLabel="Loading the board" class="flex-1 flex-row gap-3 px-4 pt-3">
      <Each of={COLUMNS}>
        {(col) => (
          <View testID={`board-loading-${col().id}`} class="w-[218px] shrink-0 flex-col gap-2">
            <View class="h-6 flex-row items-center gap-2 px-1">
              <View class={`h-[7px] w-[7px] rounded-full ${col().dot}`} />
              <Label tone="faint" medium>{col().title}</Label>
            </View>
            <View class="h-[72px] rounded-[8px] bg-surface" />
            <View class="h-[72px] rounded-[8px] bg-surface opacity-60" />
          </View>
        )}
      </Each>
    </View>
  );

  // ------------------------------------------------------------ columns

  // 218pt columns: five of them with gap-3 and px-4 fit the 1176pt board of a 1440pt window.
  const columnsRow = (empty: boolean) => (
    <Scroll testID="board-columns" horizontal class={empty ? "" : "flex-1"} contentClass="flex-row gap-3 px-4 pt-3">
      <Each of={columns()} key={(c) => c.spec.id}>
        {(col) => (
          <View testID={`board-col-${col().spec.id}`} class="w-[218px] shrink-0 flex-col gap-2">
            <View class="h-6 flex-row items-center gap-2 px-1">
              <View class={`h-[7px] w-[7px] rounded-full ${col().spec.dot}`} />
              <Label tone="strong" medium>{col().spec.title}</Label>
              <Label testID={`board-col-${col().spec.id}-count`} size="sm" tone="faint">{String(col().cards.length + col().older)}</Label>
            </View>
            <If when={empty}>
              <Label testID={`board-col-${col().spec.id}-empty`} size="sm" tone="faint" class="px-1">{col().spec.empty}</Label>
            </If>
            <If when={!empty}>
              <Scroll class="flex-1" contentClass="flex-col gap-2 pb-4">
                <If when={col().spec.id === "queued" && store.canAct()}>{newTaskBox}</If>
                <If when={col().spec.id === "review" && col().cards.length > 0}>
                  <Label size="xs" tone="faint" class="px-1">{REVIEW_NOTE}</Label>
                </If>
                <Each of={col().cards} key={(c) => c.task.id}>{(c) => card(c)}</Each>
                <If when={col().cards.length === 0 && !(col().spec.id === "queued" && store.canAct())}>
                  <Label size="sm" tone="faint" class="px-1">{filtered() ? "No matching tasks" : col().spec.empty}</Label>
                </If>
                <If when={col().spec.id === "done" && (col().older > 0 || showOlder())}>
                  <View
                    testID="board-done-older"
                    role="button"
                    accessibilityLabel="Show older"
                    onPress={() => showOlder.set(!showOlder())}
                    class="h-7 items-center justify-center rounded-[6px] hover:bg-raised"
                  >
                    <Label size="sm" tone="muted">{showOlder() ? "Show fewer" : `Show ${col().older} older`}</Label>
                  </View>
                </If>
              </Scroll>
            </If>
          </View>
        )}
      </Each>
    </Scroll>
  );

  return (
    <View testID="screen-board" class="flex-1 flex-col bg-background">
      <If
        when={store.board() !== null || store.online()}
        else={<Empty testID="board-offline" title="Board" message="Connect to a machine to see its project's board." />}
      >
        {header}
        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">
            <If when={store.statusLoaded()} else={skeleton}>
              <If when={emptyBoard() && !filtered()} else={columnsRow(false)}>
                {columnsRow(true)}
                {startBox}
              </If>
            </If>
          </View>
          <If when={!props.onOpenTask && selected() !== null}>
            <View testID="board-detail-pane" class="w-80 flex-col gap-2 border-l border-hairline bg-surface p-3">
              <View class="flex-row items-center">
                <Label size="xs" tone="faint" class="flex-1">TASK</Label>
                <ActionButton testID="board-detail-close" label="Close" kind="ghost" size="sm" onPress={() => selected.set(null)} />
              </View>
              <TaskDetail store={store} id={selected()!} touch={false} onAction={run} onOpenAgent={openAgent} onSelectTask={(id) => selected.set(id)} />
            </View>
          </If>
        </View>
      </If>
      <ConfirmDialog testID="board-dialog" spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

/** Gate result with its glyph and colour (never colour alone): ✓ pass, ✗ fail, ◌ running. */
function GateMark(props: { gate: Gate; testID?: string }) {
  const glyph = () => (props.gate === "pass" ? "✓" : props.gate === "fail" ? "✗" : "◌");
  const tone = () => (props.gate === "pass" ? "green" : props.gate === "fail" ? "red" : "blue");
  return (
    <View testID={props.testID} accessibilityLabel={`gate ${props.gate}`} class="flex-row items-center gap-1">
      <Label size="sm" tone={tone()}>{`${glyph()} gate`}</Label>
    </View>
  );
}

/** The assignee's status on a card foot: a pill for needs-you / failed / blocked, the spinner while working. */
function CardStatus(props: { state: string; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.state} class="flex-row items-center">
      <If when={props.state === "needs-you"}>
        <Pill label="Needs you" tone="amber" />
      </If>
      <If when={props.state === "failed"}>
        <Pill label="Failed" tone="red" />
      </If>
      <If when={props.state === "blocked"}>
        <View class="h-[18px] flex-row items-center rounded-[4px] bg-tone-violet-bg px-1.5">
          <Text class="font-sans text-[11px] leading-[14px] font-medium text-tone-violet">Blocked</Text>
        </View>
      </If>
      <If when={props.state === "working"}>
        <StatusIndicator status="working" />
      </If>
    </View>
  );
}

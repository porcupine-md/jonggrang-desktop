// v4 kanban board (design/v4-SPEC.md §3.3, 04-board-kanban.png) and the empty
// board (§3.6, 08-empty-board.png). Columns follow jonggrang's task status; cards
// are never dragged. New work goes to the lead as a prompt (store.newTask); the
// header's New task is the full task_add form. Read-only mode hides every action.
import { cleanup, effect, type InputRef, keymap, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { type AgentView, draftKey, draftOf, goalSentIn, setDraft, setGoalSent, type Store } from "../../store";
import { composerFocusRequest, shortcutLabel } from "../../shell/menu";
import { boardStatusFor, type BoardStatus, boardViewFor, type BoardView, loadBoardViews, setBoardStatus, setBoardView } from "../../settings";
import { ActionButton, ConfirmDialog, errorText, type ConfirmSpec, HarnessIcon, Icon, type IconName, KeyChip, Label, Menu, Pill } from "../../ui";
import { heldList, listHover } from "../../ui/holdOrder";
import { Composer } from "../agent/Composer";
import { holdWording, isNotReadyError, notReadyReason, RecipientChip, RecipientMenu, recipientsOf, sendOrHold } from "../agent/Recipient";
import type { ScreenProps } from "../types";
import * as A from "./actions";
import {
  COLUMNS,
  assigneesOf,
  type BoardFilter,
  type Card,
  cardsOf,
  columnsFor,
  columnsOf,
  effectiveStatus,
  type Gate,
  gateOf,
  footMeta,
  LIST_SORTS,
  listRowsOf,
  type ListSort,
  headerLine,
  sortCards,
  type SortBy,
  mineIds,
  NO_FILTER,
  openDeps,
  PAGE,
  pageOf,
  PLANNING_DONE_MS,
  planningLeft,
  REVIEW_NOTE,
  statusCounts,
  STATUS_FILTERS,
  SUGGESTIONS,
} from "./kanbanModel";
import { CardStatus, ChipButton, EscapeKey, GateMark, IconButton, ViewSwitch } from "./parts";
import { TaskDetail } from "./TaskDetail";
import { TaskList, TaskListSkeleton } from "./TaskList";
import { BoardTrustBanner } from "./trust";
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
  const input = () => ({
    tasks: tasks(),
    leases: store.board()?.leases ?? [],
    views: views(),
    reviewQueue: store.reviewQueue(),
    userLanes: store.userLanes(),
    filter: filter(),
    showOlder: showOlder(),
  });
  // Ongoing | Done | All (list and kanban), remembered per project; until the user picks one,
  // Ongoing while anything is in flight, else All. BB-18: that default is read once per project,
  // when its tasks first load; tasks arriving later (the lead's first ones) never switch it.
  const autoStatus = signal<{ project: string; status: BoardStatus } | null>(null);
  effect(() => {
    const p = project();
    if (!store.statusLoaded()) return;
    const list = tasks();
    untracked(() => {
      if (autoStatus()?.project !== p) autoStatus.set({ project: p, status: effectiveStatus(null, list) });
    });
  });
  const status = (): BoardStatus => {
    const picked = boardStatusFor(project());
    if (picked) return picked;
    const a = autoStatus();
    return a && a.project === project() ? a.status : effectiveStatus(null, tasks());
  };
  const setStatus = (s: BoardStatus) => void setBoardStatus(untracked(project), s);
  const cards = () => cardsOf(input());
  const counts = () => statusCounts(cards());
  const columns = () => columnsFor(columnsOf(input()), status());
  // Kanban | List (desktop and tablet), remembered per project.
  void loadBoardViews();
  const view = () => boardViewFor(project());
  const setView = (v: BoardView) => void setBoardView(untracked(project), v);
  const toggleView = () => setView(untracked(view) === "kanban" ? "list" : "kanban");
  keymap.bind("mod+shift+l", toggleView, { when: "always" });
  keymap.bind("v", toggleView, { when: "notEditing" });
  const listSort = signal<ListSort>("state");
  const listRows = () => listRowsOf(cards(), status(), listSort(), showOlder());
  const emptyBoard = () => tasks().filter((t) => t.status !== "cancelled").length === 0;
  // The Inbox's Needs-you section, counted the same way: agents waiting (permission, question,
  // trust, a host confirm, a lease ask), not only tasks (v5 real-host round, open item 5).
  const needsYouCount = () => store.attentionIn("needs-you").length;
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
    return a === null ? "Assignee" : a === "" ? "Unassigned" : store.agentName(a);
  };

  let filterInput: InputRef | undefined;
  const filterFocused = signal(false);
  // "/" focuses the filter; N opens New task (both only while no field has the keys).
  keymap.bind("/", () => filterInput?.focus(), { when: "notEditing" });
  keymap.bind(
    "n",
    () => {
      if (store.canAct()) run(A.addTask(store));
    },
    { when: "notEditing" },
  );

  const header = (
    // One row down to a 1000pt board: the summary shrinks (ellipsis) before anything wraps.
    <View testID="board-header" class="flex-row items-center gap-2 border-b border-hairline px-4 py-2.5">
      <Label testID="board-title" size="lg" tone="strong" medium class="shrink-0">Board</Label>
      <Label testID="board-summary" size="sm" tone="muted" truncate class="min-w-0 shrink">{headerLine(project(), tasks(), views())}</Label>
      <ViewSwitch
        testID="board-view"
        label={`Board view (${shortcutLabel("mod+shift+l")} or V)`}
        segments={[
          { id: "kanban", label: "Kanban", icon: "kanban" },
          { id: "list", label: "List", icon: "menu" },
        ]}
        value={view()}
        onChange={(v) => setView(v as BoardView)}
      />
      <ViewSwitch
        testID="board-status"
        label="Show tasks"
        segments={STATUS_FILTERS.map((f) => ({ id: f.id, label: f.label, count: counts()[f.id] }))}
        value={status()}
        onChange={(v) => setStatus(v as BoardStatus)}
      />
      <View class="min-w-0 flex-1" />
      <If when={store.mode() === "read-only"}>
        <Pill testID="board-readonly" label="Read-only" />
      </If>
      <View
        testID="board-filter-box"
        onFocusIn={() => filterFocused.set(true)}
        onFocusOut={() => filterFocused.set(false)}
        class={`h-7 w-[168px] shrink-0 flex-row items-center gap-1.5 rounded-[6px] border bg-raised px-2 ${filterFocused() ? "border-tone-blue" : "border-transparent"}`}
      >
        <Icon testID="board-filter-icon" name="search" size={14} tone="faint" />
        <Input
          testID="board-filter"
          ref={(r: InputRef) => {
            filterInput = r;
          }}
          value={filter().query}
          placeholder="Filter tasks"
          accessibilityLabel="Filter tasks"
          onChange={(e) => setFilter({ query: e.value })}
          onKeyDown={(e) => {
            if (e.key === "Escape") filterInput?.blur?.();
          }}
          class="h-6 flex-1 bg-raised font-sans text-[13px] text-foreground"
        />
        <If when={!filterFocused() && !filter().query}>
          <KeyChip testID="board-filter-hint" keys="/" />
        </If>
      </View>
      <Menu
        testID="board-assignee"
        trigger={<ChipButton testID="board-assignee-button" label={assigneeLabel()} chevron />}
        items={assigneeItems()}
        onSelect={(id) => setFilter({ assignee: id === ALL ? null : id === UNASSIGNED ? "" : id })}
      />
      <ChipButton
        testID="board-needs-you"
        label={`Needs you · ${needsYouCount()}`}
        active={filter().needsYou}
        tone="amber"
        dim={needsYouCount() === 0 && !filter().needsYou}
        onPress={() => setFilter({ needsYou: !filter().needsYou })}
      />
      <ChipButton
        testID="board-mine"
        label={mineCount() > 0 ? `Mine · ${mineCount()}` : "Mine"}
        active={filter().mine}
        onPress={() => setFilter({ mine: !filter().mine })}
      />
      {/* BB-21: the sort button's slot is kept in Kanban too, so switching views never shifts the toolbar. */}
      <View testID="board-sort-slot" class="h-[22px] w-[22px] shrink-0">
        <If when={view() === "list"}>
          <Menu
            testID="board-sort"
            trigger={<IconButton testID="board-sort-button" icon="chevrons-up-down" label={`Sort: ${LIST_SORTS.find((x) => x.id === listSort())!.label.toLowerCase()}`} active={listSort() !== "state"} />}
            items={LIST_SORTS.map((x) => ({ id: x.id, label: x.label, checked: listSort() === x.id }))}
            onSelect={(id) => listSort.set(id as ListSort)}
          />
        </If>
      </View>
      <If when={store.canAct()}>
        <ActionButton testID="board-add-task" label="New task" icon="plus" keyHint="N" kind="primary" size="sm" onPress={() => run(A.addTask(store))} />
      </If>
    </View>
  );

  // ------------------------------------------------------------ cards

  // v6 F5: while the pointer is over the board, cards keep their places in each column; a card
  // that left a column stays faded there (no presses) and collapses once the pointer leaves.
  const boardHover = listHover();
  const card = (c: () => Card, gone: () => boolean = () => false) => {
    const id = () => c().task.id;
    const hover = signal(false);
    const menuOpen = signal(false);
    const meta = () => {
      const m = store.taskMeta(id());
      return footMeta(c().task, c().column === "doing" ? { files: m.files } : { commit: m.commit });
    };
    // Doing cards show the changed-file count: read it once per task (diff {task}).
    effect(() => {
      if (c().column === "doing") untracked(() => void store.loadTaskFiles(id()).catch(() => undefined));
    });
    const border = () =>
      current() === id() ? "border-tone-blue" : c().state === "needs-you" ? "border-tone-amber" : c().state === "failed" ? "border-tone-red" : "border-transparent";
    const menuItems = () => [
      ...(c().task.status === "review" || c().task.status === "blocked" ? [{ id: "retry", label: "Retry" }] : []),
      ...(c().task.status !== "done" ? [{ id: "cancel", label: "Cancel…", destructive: true }] : []),
    ];
    return (
      <View
        testID={`board-card-${id()}${gone() ? "-gone" : ""}`}
        role="button"
        accessibilityLabel={`${id()} ${c().task.title}`}
        accessibilityState={{ disabled: gone() }}
        onPress={() => {
          if (!gone()) openTask(id());
        }}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        style={gone() ? { pointerEvents: "none" } : undefined}
        class={`flex-col gap-1.5 rounded-[8px] border bg-surface px-3 py-2.5 hover:bg-raised ${gone() ? "opacity-40" : ""} ${border()}`}
      >
        <View class="flex-row items-center gap-2">
          <Code tone="faint" class="flex-1" truncate>{id()}</Code>
          <If when={gateOf(c().task)}>
            <GateMark testID={`board-card-${id()}-gate`} gate={gateOf(c().task)!} />
          </If>
          <If when={store.canAct() && menuItems().length > 0 && (hover() || menuOpen() || current() === id())}>
            <Menu
              testID={`board-card-${id()}-menu`}
              trigger={<IconButton testID={`board-card-${id()}-menu-button`} icon="more" label="Task actions" />}
              items={menuItems()}
              onOpenChange={(o: boolean) => menuOpen.set(o)}
              onSelect={(m) => run(m === "retry" ? A.retryTask(store, id()) : A.cancelTask(store, id()))}
            />
          </If>
        </View>
        <Label testID={`board-card-${id()}-title`} tone="strong" medium>{c().task.title || id()}</Label>
        <Each of={openDeps(c().task, tasks())}>
          {(d) => <Label size="sm" tone="faint">{`↳ after ${d()}`}</Label>}
        </Each>
        {/* BB-19: the chips (Needs you, the meta) wrap to a second row before the name truncates; the
            name shrinks (ellipsis) only when it alone is wider than the card. */}
        <View testID={`board-card-${id()}-foot`} class="min-w-0 flex-row flex-wrap items-center gap-x-1.5 gap-y-1">
          <If when={c().task.assignee} else={<Label size="sm" tone="faint">unassigned</Label>}>
            <View testID={`board-card-${id()}-who`} class="min-w-0 max-w-full flex-row items-center gap-1.5">
              <HarnessIcon harness={c().assignee?.harness || undefined} name={store.agentName(c().task.assignee!)} size={16} />
              <Label testID={`board-card-${id()}-assignee`} size="sm" tone="muted" class="min-w-0 shrink" truncate>{store.agentName(c().task.assignee!)}</Label>
            </View>
            <CardStatus testID={`board-card-${id()}-status`} state={c().state} />
          </If>
          <View class="min-w-0 flex-1" />
          <If when={meta()}>
            <Code testID={`board-card-${id()}-meta`} tone="faint" class="shrink-0 pr-px">{meta()!}</Code>
          </If>
        </View>
      </View>
    );
  };

  // ------------------------------------------------------------ the lead planning (v6 F12)

  const leadName = () => store.leadAgent()?.name ?? null;
  const leadNow = () => (leadName() ? store.agentView(leadName()!) : null);
  const leadQueued = () => (leadName() ? (store.queue()[leadName()!] ?? null) : null);
  /** "sends when lead is ready (trust prompt open)". */
  const leadHoldText = () => {
    const v = leadNow();
    const reason = notReadyReason(v) ?? (isNotReadyError(leadQueued()?.error ?? null) ? "the host says it is not ready" : null);
    return holdWording(leadName() ?? "lead", reason);
  };
  const liveTaskCount = () => tasks().filter((t) => t.status !== "cancelled").length;
  const goalNow = () => goalSentIn(project());
  const planning = () => !!goalNow() && !!leadName();
  const tasksSoFar = () => Math.max(0, liveTaskCount() - (goalNow()?.tasksBefore ?? 0));
  const leadHeld = () => !!goalNow()?.held && !!leadQueued();
  const leadNeedsYou = () => leadNow()?.state === "needs-you";
  // BB-06: the line goes once the lead has made tasks and stayed idle PLANNING_DONE_MS (a quiet
  // moment between tool calls does not end it), or added no task for PLANNING_QUIET_MS, or after
  // PLANNING_MAX_MS whatever happens (kanbanModel.planningLeft). The idle and last-task times are
  // kept as absolute times: the lead's view changes on every poll, and restarting a relative
  // timer there kept the line up forever.
  const leadIdle = (): boolean | null => {
    const v = leadNow();
    if (!v) return null;
    return !v.busy && v.state !== "working" && v.state !== "needs-you";
  };
  const idleSince = signal<number | null>(null);
  const lastTaskAt = signal<number | null>(null);
  // The first reading of the lead since the board opened: idle then, long after the goal (the
  // user opens the board later), ends the line at once.
  let firstReading = true;
  effect(() => {
    const idle = leadIdle();
    untracked(() => {
      if (idle === null) return;
      const first = firstReading;
      firstReading = false;
      if (!idle) idleSince.set(null);
      else if (idleSince() == null) {
        const g = goalNow();
        const late = first && !!g && Date.now() - g.at > PLANNING_DONE_MS;
        idleSince.set(late ? Date.now() - PLANNING_DONE_MS : Date.now());
      }
    });
  });
  // tasks() changes on every poll: only a higher count is a new task.
  let seenTasks = 0;
  effect(() => {
    const n = tasksSoFar();
    if (n > seenTasks) untracked(() => lastTaskAt.set(Date.now()));
    seenTasks = n;
  });
  effect(() => {
    const g = goalNow();
    if (!g) return;
    const left = planningLeft({ now: Date.now(), goalAt: g.at, tasksSoFar: tasksSoFar(), held: leadHeld(), idleSince: idleSince(), lastTaskAt: lastTaskAt() });
    const p = untracked(project);
    const timer = setTimeout(() => setGoalSent(p, null), left);
    return () => clearTimeout(timer);
  });
  const planningLine = (testID: string) => (
    <View testID={testID} class="flex-col gap-1 rounded-[8px] border border-hairline bg-background px-3 py-2">
      <View class="flex-row items-center gap-2">
        <Text class={`text-[13px] leading-[18px] ${leadHeld() ? "text-tone-amber" : "text-info"}`}>{leadHeld() ? "◌" : "◐"}</Text>
        <Label testID={`${testID}-title`} tone="strong" medium class="min-w-0 shrink" truncate>
          {leadHeld()
            ? `Queued · ${leadHoldText()}`
            : `${leadName()} is planning · ${tasksSoFar()} ${tasksSoFar() === 1 ? "task" : "tasks"} so far`}
        </Label>
        <View class="flex-1" />
        <ActionButton testID={`${testID}-open`} label={`Open ${leadName()}`} kind="ghost" size="sm" onPress={() => openAgent(leadName()!)} />
        <ActionButton testID={`${testID}-close`} label="Hide" kind="ghost" size="sm" onPress={() => setGoalSent(untracked(project), null)} />
      </View>
      <If when={!leadHeld() && leadNow()?.activity}>
        <Label testID={`${testID}-activity`} size="sm" tone="muted" truncate>{leadNow()?.activity ?? ""}</Label>
      </If>
      <If when={leadHeld() && leadQueued()?.error}>
        <Label testID={`${testID}-error`} size="sm" tone="red" truncate>{`✖ Not sent yet: ${leadQueued()?.error ?? ""}`}</Label>
      </If>
      <If when={!leadHeld() && leadNeedsYou()}>
        <View class="flex-row items-center gap-2">
          <Label testID={`${testID}-needs`} size="sm" tone="amber" class="flex-1">{`${leadName()} needs your approval to go on`}</Label>
          <ActionButton testID={`${testID}-review`} label="Review" kind="primary" size="sm" onPress={() => openAgent(leadName()!)} />
        </View>
      </If>
    </View>
  );
  // Above the columns once tasks are in (the empty board shows it in its box).
  const planningBanner = (
    <If when={planning() && !(emptyBoard() && !filtered())}>
      <View class="px-4 pt-3">{planningLine("board-planning")}</View>
    </If>
  );

  // ------------------------------------------------------------ new task box (top of Queued)

  // v6 F1: both boxes keep their text in store/drafts.ts (it survives leaving the Board), a send
  // the lead cannot take yet is held and sent when it can, and any other error shows under the box.
  const draft = storedDraft(() => draftKey("board-newtask", project()));
  const draftError = signal<string | null>(null);
  const draftHeld = signal(false);
  const sending = signal(false);
  const addDraft = async () => {
    const text = draft().trim();
    const l = leadName();
    if (!text || sending()) return;
    sending.set(true);
    draftError.set(null);
    draftHeld.set(false);
    try {
      const how = l ? await sendOrHold(store, l, text, () => store.newTask(text)) : await store.newTask(text).then(() => "sent" as const);
      draft.set("");
      draftHeld.set(how === "held");
    } catch (e) {
      draftError.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };

  const draftFocused = signal(false);
  const newTaskBox = (
    <View
      testID="board-newtask"
      onFocusIn={() => draftFocused.set(true)}
      onFocusOut={() => draftFocused.set(false)}
      class={`flex-col gap-2 rounded-[8px] border bg-surface px-3 py-2.5 ${draftFocused() ? "border-tone-blue" : "border-hairline"}`}
    >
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
      <If when={draftHeld() && leadQueued()}>
        <Label testID="board-newtask-held" size="sm" tone="amber">{`Queued · ${leadHoldText()}`}</Label>
      </If>
      <If when={draftError()}>
        <Label testID="board-newtask-error" size="sm" tone="red">{`✖ ${draftError()!}`}</Label>
      </If>
    </View>
  );

  // ------------------------------------------------------------ empty board box (§3.6)

  const goal = storedDraft(() => draftKey("board-goal", project()));
  /** Who the last goal went to ("" = the lead, through newTask), null before one is sent. */
  const goalSent = signal<string | null>(null);
  /** The empty box's recipient (C2's chip): the lead unless the user picks another agent. */
  const goalTo = signal<string | null>(null);
  const goalMenu = signal(false);
  const goalRecipient = () => goalTo() ?? leadName();
  const goalOptions = () => recipientsOf(store.liveAgentViews(), { leadFirst: true });
  const goalHarness = () => goalOptions().find((o) => o.name === goalRecipient())?.harness ?? store.leadAgent()?.kind ?? "claude";
  const toLead = () => goalRecipient() === leadName();
  const goalError = signal<string | null>(null);
  let unbindGoalKey: (() => void) | undefined;
  cleanup(() => unbindGoalKey?.());
  const sendGoal = async () => {
    const text = goal().trim();
    if (!text || sending()) return;
    sending.set(true);
    goalError.set(null);
    try {
      const to = goalRecipient();
      const lead = toLead() || !to;
      const before = liveTaskCount();
      const how = to ? await sendOrHold(store, to, text, () => (lead ? store.newTask(text) : store.prompt(to, text))) : await store.newTask(text).then(() => "sent" as const);
      goal.set("");
      goalSent.set(lead ? "" : to);
      // F12: the board shows the lead planning from here until its tasks are in.
      if (lead) setGoalSent(untracked(project), { text, at: Date.now(), tasksBefore: before, held: how === "held" });
    } catch (e) {
      goalError.set(errorText(e));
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
              // As every composer: Enter sends, Shift+Enter is a newline, Cmd/Ctrl+Enter also sends.
              submitBehavior="submit"
              onSubmit={() => void sendGoal()}
              onFocus={() => {
                unbindGoalKey?.();
                // A multiline input keeps Cmd/Ctrl+Enter from onKeyDown: take it while focused.
                unbindGoalKey = keymap.bind("mod+enter", () => void sendGoal(), { when: "always", overFocused: true });
              }}
              onBlur={() => {
                unbindGoalKey?.();
                unbindGoalKey = undefined;
              }}
              placeholder="Add passwordless login with magic links. Keep the password flow working, and cover both with tests."
              accessibilityLabel="Goal for the lead"
              onChange={(e) => {
                goal.set(e.value);
                goalSent.set(null);
              }}
              class="min-h-12 bg-background font-sans text-[13px] text-strong"
            />
            <View class="flex-row items-center gap-2">
              <RecipientChip
                testID="board-start-to"
                name={`@${goalRecipient() ?? "lead"}`}
                harness={goalHarness()}
                prefix="to"
                open={goalMenu()}
                disabled={goalOptions().length === 0}
                onPress={() => goalMenu.set(!goalMenu())}
              />
              <ActionButton testID="board-start-file" label="file" icon="at-sign" kind="ghost" size="sm" onPress={() => goal.set(`${goal()}${goal() && !goal().endsWith(" ") ? " " : ""}@`)} />
              <View class="flex-1" />
              <ActionButton
                testID="board-start-send"
                label={toLead() ? "Send to lead" : `Send to ${goalRecipient()}`}
                icon="arrow-up"
                keyHint="⏎"
                kind="primary"
                size="sm"
                busy={sending()}
                disabled={!goal().trim() || !goalRecipient()}
                onPress={() => void sendGoal()}
              />
            </View>
            <If when={goalMenu()}>
              <RecipientMenu
                testID="board-start-to-menu"
                options={goalOptions()}
                current={goalRecipient() ?? ""}
                onPick={(n) => {
                  goalTo.set(n === leadName() ? null : n);
                  goalMenu.set(false);
                }}
                onClose={() => goalMenu.set(false)}
              />
            </If>
          </View>
          <If when={!store.leadAgent()}>
            <Label testID="board-start-nolead" size="sm" tone="amber">No lead agent on this team: add one, or use New task.</Label>
          </If>
          <If when={goalSent() !== null && goalSent() !== ""}>
            <Label testID="board-start-sent" size="sm" tone="green">{`Sent to ${goalSent()}.`}</Label>
          </If>
          <If when={planning()}>{planningLine("board-start-planning")}</If>
          <If when={goalError()}>
            <Label testID="board-start-error" size="sm" tone="red">{`✖ ${goalError()!}`}</Label>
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
                  goalSent.set(null);
                }}
                class="flex-row items-center gap-3 rounded-[8px] bg-raised/50 px-3 py-2 hover:bg-raised"
              >
                <Icon testID={`board-start-suggest-${s().id}-icon`} name={s().icon as IconName} size={16} tone="muted" />
                <View class="flex-1 flex-col">
                  <Label tone="strong" medium>{s().title}</Label>
                  <Label size="sm" tone="muted">{s().sub}</Label>
                </View>
                <Icon name="chevron" size={14} tone="faint" />
              </View>
            )}
          </Each>
          <View testID="board-start-foot" class="flex-row items-center gap-1.5 pt-1">
            <Icon name="info" size={14} tone="faint" />
            <Label size="sm" tone="faint">{`Prefer to write tasks yourself? Use New task (N). You can also talk to the lead any time with ${shortcutLabel("mod+l")}.`}</Label>
          </View>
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

  // Column ⋯ menus: collapse a column to its head, sort it, and Done's "Show all".
  const collapsedCols = signal<Record<string, boolean>>({});
  /** Columns past PAGE cards that show every card ("Show N more" pressed). */
  const showMore = signal<Record<string, boolean>>({});
  const sortBy = signal<Record<string, SortBy>>({});
  const colMenu = (id: string) => [
    { id: "collapse", label: collapsedCols()[id] ? "Expand" : "Collapse" },
    { id: "sort-board", label: "Board order", checked: (sortBy()[id] ?? "board") === "board", separator: true },
    { id: "sort-updated", label: "Sort by updated", checked: sortBy()[id] === "updated" },
    { id: "sort-id", label: "Sort by id", checked: sortBy()[id] === "id" },
    ...(id === "done" ? [{ id: "show-all", label: showOlder() ? "Show fewer" : "Show all", separator: true }] : []),
  ];
  const onColMenu = (col: string, m: string) => {
    if (m === "collapse") collapsedCols.set({ ...collapsedCols(), [col]: !collapsedCols()[col] });
    else if (m === "show-all") showOlder.set(!showOlder());
    else if (m.startsWith("sort-")) sortBy.set({ ...sortBy(), [col]: m.slice(5) as SortBy });
  };

  // BB-20: columns share the board's width (176–260pt each), so five fit a 1280pt window; below
  // 5 × 176pt the row scrolls sideways, and a fade at the right edge says there is more.
  const rowWidth = signal(0);
  /** The columns need more than the board is wide: the fade and chevron at the right edge show. */
  const overflows = () => rowWidth() > 0 && rowWidth() < columns().length * COLUMN_MIN + (columns().length - 1) * 12 + 32;
  const columnsRow = (empty: boolean) => (
    <View class={empty ? "" : "flex-1"} onLayout={(e) => rowWidth.set(e.bounds.size.width)}>
    <Scroll testID="board-columns" horizontal class={empty ? "" : "flex-1"} contentClass="min-w-full flex-row gap-3 px-4 pt-3" {...boardHover.hoverProps}>
      <Each of={columns()} key={(c) => c.spec.id}>
        {(col) => {
          const held = heldList(() => sortCards(col().cards, sortBy()[col().spec.id] ?? "board"), (c) => c.task.id, boardHover.over);
          // v6-PERF C7: the first PAGE cards, then "Show N more" (keyed, so a new task adds one card).
          const page = () => pageOf(held(), !!showMore()[col().spec.id]);
          return (
          <View testID={`board-col-${col().spec.id}`} class="min-w-[176px] max-w-[260px] flex-1 basis-0 shrink-0 flex-col gap-2">
            <View class="h-6 flex-row items-center gap-2 px-1">
              <View class={`h-[7px] w-[7px] rounded-full ${col().spec.dot}`} />
              <Label tone="strong" medium>{col().spec.title}</Label>
              <Label testID={`board-col-${col().spec.id}-count`} size="sm" tone="faint">{String(col().cards.length + col().older)}</Label>
              <View class="flex-1" />
              <If when={!empty}>
                <Menu
                  testID={`board-col-${col().spec.id}-menu`}
                  trigger={<IconButton testID={`board-col-${col().spec.id}-menu-button`} icon="more" label={`${col().spec.title} column`} />}
                  items={colMenu(col().spec.id)}
                  onSelect={(m) => onColMenu(col().spec.id, m)}
                />
              </If>
            </View>
            <If when={empty}>
              <Label testID={`board-col-${col().spec.id}-empty`} size="sm" tone="faint" class="px-1">{col().spec.empty}</Label>
            </If>
            <If when={!empty && collapsedCols()[col().spec.id]}>
              <Label testID={`board-col-${col().spec.id}-collapsed`} size="sm" tone="faint" class="px-1">{`${col().cards.length + col().older} hidden`}</Label>
            </If>
            <If when={!empty && !collapsedCols()[col().spec.id]}>
              <Scroll class="flex-1" contentClass="flex-col gap-2 pb-4">
                <If when={col().spec.id === "queued" && store.canAct()}>{newTaskBox}</If>
                <If when={col().spec.id === "review" && col().cards.length > 0}>
                  <Label size="xs" tone="faint" class="px-1">{REVIEW_NOTE}</Label>
                </If>
                <Each of={page().shown} key={(h) => h.key}>{(h) => card(() => h().item, () => h().gone)}</Each>
                <If when={page().more > 0 || (!!showMore()[col().spec.id] && held().length > PAGE)}>
                  <View
                    testID={`board-col-${col().spec.id}-more`}
                    role="button"
                    accessibilityLabel={page().more > 0 ? `Show ${page().more} more` : "Show fewer"}
                    onPress={() => showMore.set({ ...showMore(), [col().spec.id]: !showMore()[col().spec.id] })}
                    class="h-7 items-center justify-center rounded-[6px] hover:bg-raised"
                  >
                    <Label size="sm" tone="muted">{page().more > 0 ? `Show ${page().more} more` : "Show fewer"}</Label>
                  </View>
                </If>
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
          );
        }}
      </Each>
    </Scroll>
    <If when={overflows()}>
      <View testID="board-columns-more" style={{ pointerEvents: "none" }} class="absolute bottom-0 right-0 top-0 w-7 items-center justify-center bg-background/80">
        <Icon name="chevron" size={14} tone="muted" />
      </View>
    </If>
    </View>
  );

  // ------------------------------------------------------------ list view

  const listView = (
    <TaskList
      store={store}
      rows={() => listRows().rows}
      older={() => listRows().older}
      tasks={tasks}
      status={status}
      filtered={filtered}
      current={current}
      openTask={openTask}
      run={run}
      showOlder={showOlder}
      setShowOlder={(v) => showOlder.set(v)}
      showAll={() => setStatus("all")}
    />
  );

  // ------------------------------------------------------------ ⌘L dock (to the lead)

  // ⌘L on the Board docks a composer to the lead at the bottom; Esc in it (empty) closes it.
  // The counter's value when the board mounts is ignored (shell/menu.ts).
  const dock = signal(false);
  let seenFocus = untracked(composerFocusRequest);
  effect(() => {
    const n = composerFocusRequest();
    if (n === seenFocus) return;
    seenFocus = n;
    untracked(() => {
      if (store.canAct() && store.leadAgent()) dock.set(true);
    });
  });
  const lead = () => store.leadAgent();
  const leadView = () => (lead() ? store.agentView(lead()!.name) : null);
  const dockSlot = (
    <If when={dock() && lead()}>
      <View testID="board-dock" class="border-t border-hairline bg-background px-4 py-3">
        <EscapeKey onEscape={() => dock.set(false)} />
        <Composer
          testID="board-dock-composer"
          agent={lead()!.name}
          harness={leadView()?.harness ?? lead()!.kind ?? "claude"}
          busy={!!leadView()?.busy}
          recipient={lead()!.name}
          prefix="to"
          autoFocus
          store={store}
          send={(t) => store.prompt(lead()!.name, t)}
          typeToTerminal={async (t) => {
            await store.prompt(lead()!.name, t);
          }}
          stop={() => void store.stopAgent(lead()!.name).catch(() => undefined)}
          onViewAgent={openAgent}
          onClose={() => dock.set(false)}
          queueSlot
        />
      </View>
    </If>
  );

  return (
    <View testID="screen-board" class="flex-1 flex-col bg-background">
      <If
        when={store.board() !== null || store.online()}
        else={<Empty testID="board-offline" title="Board" message="Connect to a machine to see its project's board." />}
      >
        {header}
        <BoardTrustBanner store={store} />
        {planningBanner}
        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">
            <If when={view() === "kanban"}>
              <If when={store.statusLoaded()} else={skeleton}>
                <If when={emptyBoard() && !filtered()} else={columnsRow(false)}>
                  {columnsRow(true)}
                  {startBox}
                </If>
              </If>
            </If>
            <If when={view() === "list"}>
              <If when={store.statusLoaded()} else={<TaskListSkeleton />}>
                <If when={emptyBoard() && !filtered()} else={listView}>
                  {startBox}
                </If>
              </If>
            </If>
            {dockSlot}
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

export { PLANNING_DONE_MS, PLANNING_MAX_MS, PLANNING_QUIET_MS } from "./kanbanModel";
/** A Kanban column's narrowest width (pt, BB-20): five of them fit a 1280pt window. */
const COLUMN_MIN = 176;

/** A draft in store/drafts.ts under `key` (it follows the project), read and set like a signal. */
function storedDraft(key: () => string) {
  return Object.assign(() => draftOf(key()), { set: (v: string) => setDraft(untracked(key), v) });
}

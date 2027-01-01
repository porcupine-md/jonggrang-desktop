// v4 kanban board (design/v4-SPEC.md §3.3, 04-board-kanban.png) and the empty
// board (§3.6, 08-empty-board.png). Columns follow jonggrang's task status; cards
// are never dragged. New work goes to the lead as a prompt (store.newTask); the
// header's New task is the full task_add form. Read-only mode hides every action.
import { cleanup, effect, type InputRef, keymap, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { AgentView, Store } from "../../store";
import { composerFocusRequest, shortcutLabel } from "../../shell/menu";
import { ActionButton, ConfirmDialog, type ConfirmSpec, HarnessIcon, Icon, type IconName, KeyChip, Label, Menu, Pill, Spinner } from "../../ui";
import { Composer } from "../agent/Composer";
import { RecipientChip, RecipientMenu, recipientsOf } from "../agent/Recipient";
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
  sortCards,
  type SortBy,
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
    <View testID="board-header" class="flex-row flex-wrap items-center gap-2 border-b border-hairline px-4 py-2.5">
      <Label testID="board-title" size="lg" tone="strong" medium>Board</Label>
      <Label testID="board-summary" size="sm" tone="muted">{headerLine(project(), tasks(), views())}</Label>
      <View class="flex-1" />
      <If when={store.mode() === "read-only"}>
        <Pill testID="board-readonly" label="Read-only" />
      </If>
      <View
        testID="board-filter-box"
        onFocusIn={() => filterFocused.set(true)}
        onFocusOut={() => filterFocused.set(false)}
        class={`h-7 w-[220px] flex-row items-center gap-1.5 rounded-[6px] border bg-raised px-2 ${filterFocused() ? "border-tone-blue" : "border-transparent"}`}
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
      <If when={store.canAct()}>
        <ActionButton testID="board-add-task" label="New task" icon="plus" keyHint="N" kind="primary" size="sm" onPress={() => run(A.addTask(store))} />
      </If>
    </View>
  );

  // ------------------------------------------------------------ cards

  const card = (c: () => Card) => {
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
        testID={`board-card-${id()}`}
        role="button"
        accessibilityLabel={`${id()} ${c().task.title}`}
        onPress={() => openTask(id())}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        class={`flex-col gap-1.5 rounded-[8px] border bg-surface px-3 py-2.5 hover:bg-raised ${border()}`}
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
        <View testID={`board-card-${id()}-foot`} class="flex-row items-center gap-1.5">
          <If when={c().task.assignee} else={<Label size="sm" tone="faint">unassigned</Label>}>
            <HarnessIcon harness={c().assignee?.harness || undefined} name={store.agentName(c().task.assignee!)} size={16} />
            <Label testID={`board-card-${id()}-assignee`} size="sm" tone="muted" truncate>{store.agentName(c().task.assignee!)}</Label>
            <CardStatus testID={`board-card-${id()}-status`} state={c().state} />
          </If>
          <View class="flex-1" />
          <If when={meta()}>
            <Code testID={`board-card-${id()}-meta`} tone="faint">{meta()!}</Code>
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
      <If when={draftError()}>
        <Label testID="board-newtask-error" size="sm" tone="red">{draftError()!}</Label>
      </If>
    </View>
  );

  // ------------------------------------------------------------ empty board box (§3.6)

  const goal = signal("");
  const goalSent = signal(false);
  /** The empty box's recipient (C2's chip): the lead unless the user picks another agent. */
  const goalTo = signal<string | null>(null);
  const goalMenu = signal(false);
  const leadName = () => store.leadAgent()?.name ?? null;
  const goalRecipient = () => goalTo() ?? leadName();
  const goalOptions = () => recipientsOf(store.liveAgentViews(), { leadFirst: true });
  const goalHarness = () => goalOptions().find((o) => o.name === goalRecipient())?.harness ?? store.leadAgent()?.kind ?? "claude";
  const toLead = () => goalRecipient() === leadName();
  const goalError = signal<string | null>(null);
  const sendGoal = async () => {
    const text = goal().trim();
    if (!text || sending()) return;
    sending.set(true);
    goalError.set(null);
    try {
      const to = goalRecipient();
      if (toLead() || !to) await store.newTask(text);
      else await store.prompt(to, text);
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
                <Each of={sortCards(col().cards, sortBy()[col().spec.id] ?? "board")} key={(c) => c.task.id}>{(c) => card(c)}</Each>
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
        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">
            <If when={store.statusLoaded()} else={skeleton}>
              <If when={emptyBoard() && !filtered()} else={columnsRow(false)}>
                {columnsRow(true)}
                {startBox}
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

/** Gate result as an icon and "gate" (never colour alone): green circle-check, red circle-x, blue spinner. */
function GateMark(props: { gate: Gate; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={`gate ${props.gate}`} class="flex-row items-center gap-1">
      <If when={props.gate === "running"}>
        <View class="h-[14px] w-[14px] items-center justify-center">
          <Spinner testID={props.testID ? `${props.testID}-spinner` : undefined} size={11} label="" />
        </View>
      </If>
      <If when={props.gate !== "running"}>
        <Icon
          testID={props.testID ? `${props.testID}-icon` : undefined}
          name={props.gate === "pass" ? "circle-check" : "circle-x"}
          tone={props.gate === "pass" ? "green" : "red"}
          size={14}
        />
      </If>
      <Label size="sm" tone="faint">gate</Label>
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
        <Spinner size={10} />
      </If>
    </View>
  );
}

/** A header chip (raised, h-22): optional chevron for a menu, a tinted active state, dimmed at zero. */
function ChipButton(props: { label: string; chevron?: boolean; active?: boolean; tone?: "amber" | "blue"; dim?: boolean; onPress?: () => void; testID?: string }) {
  const box = () => (props.active ? (props.tone === "amber" ? "bg-tone-amber-bg" : "bg-primary/20") : "bg-raised hover:bg-surface1");
  const text = () => (props.active ? (props.tone === "amber" ? "text-tone-amber" : "text-tone-blue") : props.dim ? "text-faint" : "text-strong");
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      onPress={props.onPress}
      class={`h-[22px] flex-row items-center gap-1 rounded-[6px] px-2 ${box()}`}
    >
      <Text class={`font-sans text-[12px] leading-[16px] font-medium ${text()}`}>{props.label}</Text>
      <If when={props.chevron}>
        <Icon testID={props.testID ? `${props.testID}-chevron` : undefined} name="chevron-down" size={12} tone="muted" />
      </If>
    </BaseButton>
  );
}

/** Binds Esc while mounted (a focused native input keeps Escape from its own onKeyDown). */
function EscapeKey(props: { onEscape: () => void }) {
  keymap.bind("escape", () => props.onEscape(), { when: "always" });
  return <View />;
}

/** A 22pt ghost button with one line icon (card and column ⋯). */
function IconButton(props: { icon: IconName; label: string; testID?: string }) {
  return (
    <BaseButton testID={props.testID} accessibilityLabel={props.label} class="h-[22px] w-[22px] items-center justify-center rounded-[6px] hover:bg-surface1">
      <Icon name={props.icon} size={14} tone="muted" />
    </BaseButton>
  );
}

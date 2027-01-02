// The desktop Board's List view (v4, the candi board's flat list): one 36pt row per
// task, its state as candi's status icon, ongoing rows first. It shares the kanban's
// filter, chips, status filter, New task and drawer; the phone keeps its own list (list.tsx).
import { keymap, Scroll, signal, untracked, View } from "nsh";
import type { BoardStatus } from "../../settings";
import type { Store, TaskSummary } from "../../store";
import { type ConfirmSpec, HarnessIcon, Icon, Label, Menu, TaskStatusIcon } from "../../ui";
import { heldList, listHover } from "../../ui/holdOrder";
import { ago } from "../machines/rows";
import * as A from "./actions";
import { footMeta, gateOf, openDeps, PAGE, pageOf, stepRow, type Card } from "./kanbanModel";
import { taskSince, taskStatus } from "./model";
import { CardStatus, GateMark, IconButton } from "./parts";
import { Code } from "./v3";

export interface TaskListProps {
  store: Store;
  /** The rows shown, in order (kanbanModel.listRowsOf). */
  rows: () => Card[];
  /** Done rows hidden behind "Show N older". */
  older: () => number;
  tasks: () => TaskSummary[];
  /** The status filter in effect: picks the empty line. */
  status: () => BoardStatus;
  filtered: () => boolean;
  /** The task the drawer (or detail pane) shows: the row's blue outline. */
  current: () => string | null;
  openTask: (id: string) => void;
  run: (spec: ConfirmSpec) => void;
  showOlder: () => boolean;
  setShowOlder: (v: boolean) => void;
  /** "Show all" from the empty Ongoing line. */
  showAll: () => void;
}

/** The list view. J/K move the cursor, ⏎ opens its task, X selects it. */
export function TaskList(props: TaskListProps) {
  const store = props.store;
  const cursor = signal<string | null>(null);
  const picked = signal<Record<string, boolean>>({});
  const pickedIds = () => Object.keys(picked()).filter((k) => picked()[k]);

  const rowIds = () => props.rows().map((c) => c.task.id);
  const move = (dir: 1 | -1) => cursor.set(stepRow(untracked(rowIds), untracked(cursor) ?? untracked(props.current), dir));
  const focused = () => cursor() ?? props.current();
  keymap.bind("j", () => move(1), { when: "notEditing" });
  keymap.bind("k", () => move(-1), { when: "notEditing" });
  keymap.bind(
    "enter",
    () => {
      const id = untracked(focused);
      if (id && untracked(rowIds).includes(id)) props.openTask(id);
    },
    { when: "notEditing" },
  );
  keymap.bind(
    "x",
    () => {
      const id = untracked(focused);
      if (id) picked.set({ ...untracked(picked), [id]: !untracked(picked)[id] });
    },
    { when: "notEditing" },
  );

  const assigneeAgent = (t: TaskSummary) => (t.assignee ? store.agents().find((a) => a.name === t.assignee || a.id === t.assignee) : undefined);

  // v6 F5: while the pointer is over the list, rows keep their places; a row that left stays
  // faded there (no presses) and collapses once the pointer leaves.
  const listHov = listHover();
  const held = heldList(props.rows, (c) => c.task.id, listHov.over);
  // v6-PERF C7: the first PAGE rows, then "Show N more" (keyed by task id).
  const showMore = signal(false);
  const page = () => pageOf(held(), showMore());

  const row = (c: () => Card, left: () => boolean = () => false) => {
    const id = () => c().task.id;
    const hover = signal(false);
    const menuOpen = signal(false);
    const meta = () => {
      const m = store.taskMeta(id());
      return footMeta(c().task, c().column === "doing" ? { files: m.files } : { commit: m.commit });
    };
    const selected = () => focused() === id();
    const border = () =>
      selected() ? "border-tone-blue" : c().state === "needs-you" ? "border-tone-amber" : c().state === "failed" ? "border-tone-red" : "border-transparent";
    const menuItems = () => [
      ...(c().task.status === "review" || c().task.status === "blocked" ? [{ id: "retry", label: "Retry" }] : []),
      ...(c().task.status !== "done" ? [{ id: "cancel", label: "Cancel…", destructive: true }] : []),
    ];
    const age = () => ago(taskSince(c().task, assigneeAgent(c().task)));
    // A gone agent (not on the team any more): its last known name, muted, no avatar; the
    // bare id when no name was ever seen for it.
    const gone = () => !!c().task.assignee && !assigneeAgent(c().task);
    const who = () => {
      const a = c().task.assignee!;
      const n = store.agentName(a);
      return gone() && n === "former agent" ? a : n;
    };
    return (
      <View
        testID={`board-row-${id()}${left() ? "-gone" : ""}`}
        role="button"
        accessibilityLabel={`${id()} ${c().task.title}`}
        accessibilityState={{ disabled: left() }}
        onPress={() => {
          if (left()) return;
          cursor.set(id());
          props.openTask(id());
        }}
        style={left() ? { pointerEvents: "none" } : undefined}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        class={`h-9 flex-row items-center gap-2 rounded-[6px] border px-2.5 hover:bg-raised ${left() ? "opacity-40" : ""} ${border()} ${picked()[id()] ? "bg-primary/10" : ""}`}
      >
        <If when={picked()[id()]} else={<TaskStatusIcon testID={`board-row-${id()}-mark`} status={taskStatus(c().task, props.tasks())} />}>
          <Icon testID={`board-row-${id()}-picked`} name="square-check" size={14} tone="blue" />
        </If>
        <Code testID={`board-row-${id()}-id`} tone="faint" class="w-[120px] shrink-0" truncate>{id()}</Code>
        <Label testID={`board-row-${id()}-title`} tone="strong" medium truncate class="min-w-0 flex-1">{c().task.title || id()}</Label>
        <Each of={openDeps(c().task, props.tasks()).slice(0, 2)}>
          {(d) => (
            <View class="h-[18px] shrink-0 flex-row items-center rounded-[4px] bg-raised px-1.5">
              <Label testID={`board-row-${id()}-dep-${d()}`} size="sm" tone="faint">{`↳ after ${d()}`}</Label>
            </View>
          )}
        </Each>
        <View testID={`board-row-${id()}-assignee-box`} class="w-[180px] shrink-0 flex-row items-center gap-1.5">
          <If when={c().task.assignee} else={<Label size="sm" tone="faint">unassigned</Label>}>
            <If when={!gone()}>
              <HarnessIcon testID={`board-row-${id()}-avatar`} harness={c().assignee?.harness || undefined} name={who()} size={16} />
            </If>
            <Label testID={`board-row-${id()}-assignee`} size="sm" tone={gone() ? "faint" : "muted"} truncate class="min-w-0 shrink">{who()}</Label>
            <If when={c().state === "needs-you"}>
              <CardStatus testID={`board-row-${id()}-status`} state={c().state} />
            </If>
          </If>
        </View>
        <View class="w-[64px] shrink-0 flex-row items-center">
          <If when={gateOf(c().task)}>
            <GateMark testID={`board-row-${id()}-gate`} gate={gateOf(c().task)!} />
          </If>
        </View>
        <View class="w-[64px] shrink-0 flex-row items-center justify-end">
          <If when={meta()}>
            <Code testID={`board-row-${id()}-meta`} tone="faint">{meta()!}</Code>
          </If>
        </View>
        <Label testID={`board-row-${id()}-age`} size="sm" tone="faint" class="w-[32px] shrink-0 text-right">{age()}</Label>
        <View class="w-[22px] shrink-0">
          <If when={store.canAct() && menuItems().length > 0 && (hover() || menuOpen() || selected())}>
            <Menu
              testID={`board-row-${id()}-menu`}
              trigger={<IconButton testID={`board-row-${id()}-menu-button`} icon="more" label="Task actions" />}
              items={menuItems()}
              onOpenChange={(o: boolean) => menuOpen.set(o)}
              onSelect={(m) => props.run(m === "retry" ? A.retryTask(store, id()) : A.cancelTask(store, id()))}
            />
          </If>
        </View>
      </View>
    );
  };

  const emptyLine = (
    <View testID="board-list-empty" class="h-9 flex-row items-center gap-1.5 px-2.5">
      <If when={!props.filtered() && props.status() === "ongoing"} else={<Label size="sm" tone="faint">{props.filtered() ? "No matching tasks" : props.status() === "done" ? "Nothing done yet" : "No tasks"}</Label>}>
        <Label size="sm" tone="faint">Nothing in flight ·</Label>
        <View testID="board-list-show-all" role="button" accessibilityLabel="Show all" onPress={() => props.showAll()} class="rounded-[4px] px-0.5 hover:bg-raised">
          <Label size="sm" tone="blue">Show all</Label>
        </View>
      </If>
    </View>
  );

  return (
    <View testID="board-list" class="flex-1 flex-col">
      <If when={pickedIds().length > 0}>
        <View testID="board-list-picked" class="h-8 flex-row items-center gap-2 border-b border-hairline px-4">
          <Label testID="board-list-picked-count" size="sm" tone="blue" medium>{`${pickedIds().length} selected`}</Label>
          <View
            testID="board-list-picked-clear"
            role="button"
            accessibilityLabel="Clear selection"
            onPress={() => picked.set({})}
            class="h-[22px] flex-row items-center rounded-[6px] px-2 hover:bg-raised"
          >
            <Label size="sm" tone="muted">Clear</Label>
          </View>
        </View>
      </If>
      <Scroll testID="board-list-rows" class="flex-1" contentClass="flex-col gap-0.5 px-4 pb-4 pt-3" {...listHov.hoverProps}>
        <Each of={page().shown} key={(h) => h.key}>{(h) => row(() => h().item, () => h().gone)}</Each>
        <If when={page().more > 0 || (showMore() && held().length > PAGE)}>
          <View
            testID="board-list-more"
            role="button"
            accessibilityLabel={page().more > 0 ? `Show ${page().more} more` : "Show fewer"}
            onPress={() => showMore.set(!showMore())}
            class="h-7 flex-row items-center rounded-[6px] px-3 hover:bg-raised"
          >
            <Label size="sm" tone="muted">{page().more > 0 ? `Show ${page().more} more` : "Show fewer"}</Label>
          </View>
        </If>
        <If when={props.rows().length === 0}>{emptyLine}</If>
        <If when={props.older() > 0 || (props.showOlder() && props.status() === "all")}>
          <View
            testID="board-list-older"
            role="button"
            accessibilityLabel="Show older"
            onPress={() => props.setShowOlder(!props.showOlder())}
            class="h-7 flex-row items-center rounded-[6px] px-3 hover:bg-raised"
          >
            <Label size="sm" tone="muted">{props.showOlder() ? "Show fewer" : `Show ${props.older()} older`}</Label>
          </View>
        </If>
      </Scroll>
    </View>
  );
}

/** The list's loading skeleton: quiet placeholder rows. */
export function TaskListSkeleton() {
  return (
    <View testID="board-loading" accessibilityLabel="Loading the board" class="flex-1 flex-col gap-0.5 px-4 pt-3">
      <Each of={[1, 0.8, 0.6, 0.4]}>{(o) => <View class="h-9 rounded-[6px] bg-surface" style={{ opacity: o() }} />}</Each>
    </View>
  );
}

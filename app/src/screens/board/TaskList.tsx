// The desktop Board's List view (v4, a dense Linear-style list): the kanban's
// cards as 36pt rows grouped by state in column order. It shares the kanban's
// filter, chips, New task and drawer; the phone keeps its own list (list.tsx).
import { keymap, Scroll, signal, untracked, View } from "nsh";
import type { Store, TaskSummary } from "../../store";
import { type ConfirmSpec, HarnessIcon, Icon, Label, Menu, TaskGlyph } from "../../ui";
import { ago } from "../machines/rows";
import * as A from "./actions";
import { COLUMNS, footMeta, gateOf, type ListGroup, openDeps, stepRow, visibleRowIds, type Card } from "./kanbanModel";
import { taskSince, taskStatus } from "./model";
import { CardStatus, GateMark, IconButton } from "./parts";
import { Code } from "./v3";

export interface TaskListProps {
  store: Store;
  groups: () => ListGroup[];
  tasks: () => TaskSummary[];
  /** True while the board has no tasks: every group shows its one-line explanation. */
  empty?: boolean;
  filtered: () => boolean;
  /** The task the drawer (or detail pane) shows: the row's blue outline. */
  current: () => string | null;
  openTask: (id: string) => void;
  run: (spec: ConfirmSpec) => void;
  showOlder: () => boolean;
  setShowOlder: (v: boolean) => void;
}

/** The list view. J/K move the cursor, ⏎ opens its task, X selects it. */
export function TaskList(props: TaskListProps) {
  const store = props.store;
  // Done starts folded to its newest rows (+ "Show N older"); a header press folds a group away.
  const collapsed = signal<Record<string, boolean>>({});
  const cursor = signal<string | null>(null);
  const picked = signal<Record<string, boolean>>({});
  const pickedIds = () => Object.keys(picked()).filter((k) => picked()[k]);

  const rowIds = () => visibleRowIds(props.groups(), collapsed());
  const move = (dir: 1 | -1) => {
    const ids = rowIds();
    cursor.set(stepRow(ids, untracked(cursor) ?? untracked(props.current), dir));
  };
  const focused = () => cursor() ?? props.current();
  if (!props.empty) {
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
  }

  const assigneeAgent = (t: TaskSummary) => (t.assignee ? store.agents().find((a) => a.name === t.assignee) : undefined);

  const row = (c: () => Card) => {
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
    return (
      <View
        testID={`board-row-${id()}`}
        role="button"
        accessibilityLabel={`${id()} ${c().task.title}`}
        onPress={() => {
          cursor.set(id());
          props.openTask(id());
        }}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        class={`h-9 flex-row items-center gap-2 rounded-[6px] border px-2.5 hover:bg-raised ${border()} ${picked()[id()] ? "bg-primary/10" : ""}`}
      >
        <If when={picked()[id()]} else={<TaskGlyph testID={`board-row-${id()}-mark`} status={taskStatus(c().task, props.tasks())} />}>
          <Icon testID={`board-row-${id()}-picked`} name="square-check" size={14} tone="blue" />
        </If>
        <Code tone="faint" class="w-[120px] shrink-0" truncate>{id()}</Code>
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
            <HarnessIcon harness={c().assignee?.harness || undefined} name={store.agentName(c().task.assignee!)} size={16} />
            <Label testID={`board-row-${id()}-assignee`} size="sm" tone="muted" truncate class="min-w-0 shrink">{store.agentName(c().task.assignee!)}</Label>
            <CardStatus testID={`board-row-${id()}-status`} state={c().state} />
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

  const group = (g: () => ListGroup) => {
    const gid = () => g().spec.id;
    const folded = () => !!collapsed()[gid()];
    return (
      <View testID={`board-list-group-${gid()}`} class="flex-col gap-0.5">
        <View
          testID={`board-list-group-${gid()}-toggle`}
          role="button"
          accessibilityLabel={`${g().spec.title}, ${g().count} tasks`}
          onPress={() => collapsed.set({ ...collapsed(), [gid()]: !folded() })}
          class="h-8 flex-row items-center gap-2 rounded-[6px] px-2 hover:bg-raised/50"
        >
          <Icon testID={`board-list-group-${gid()}-chevron`} name={folded() ? "chevron" : "chevron-down"} size={12} tone="faint" />
          <View class={`h-[7px] w-[7px] rounded-full ${g().spec.dot}`} />
          <Label tone="strong" medium>{g().spec.title}</Label>
          <Label testID={`board-list-group-${gid()}-count`} size="sm" tone="faint">{String(g().count)}</Label>
          <If when={props.empty}>
            <Label testID={`board-list-group-${gid()}-empty`} size="sm" tone="faint" class="pl-2">{g().spec.empty}</Label>
          </If>
        </View>
        <If when={!props.empty && !folded()}>
          <Each of={g().rows} key={(c) => c.task.id}>{(c) => row(c)}</Each>
          <If when={g().count === 0}>
            <Label size="sm" tone="faint" class="px-3 py-1">{props.filtered() ? "No matching tasks" : g().spec.empty}</Label>
          </If>
          <If when={gid() === "done" && (g().older > 0 || props.showOlder())}>
            <View
              testID="board-list-older"
              role="button"
              accessibilityLabel="Show older"
              onPress={() => props.setShowOlder(!props.showOlder())}
              class="h-7 flex-row items-center rounded-[6px] px-3 hover:bg-raised"
            >
              <Label size="sm" tone="muted">{props.showOlder() ? "Show fewer" : `Show ${g().older} older`}</Label>
            </View>
          </If>
        </If>
      </View>
    );
  };

  return (
    <View testID="board-list" class={props.empty ? "flex-col" : "flex-1 flex-col"}>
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
      <Scroll class={props.empty ? "" : "flex-1"} contentClass="flex-col gap-2 px-4 pb-4 pt-3">
        <Each of={props.groups()} key={(g) => g.spec.id}>{(g) => group(g)}</Each>
      </Scroll>
    </View>
  );
}

/** The list's loading skeleton: the five group heads with quiet placeholder rows. */
export function TaskListSkeleton() {
  return (
    <View testID="board-loading" accessibilityLabel="Loading the board" class="flex-1 flex-col gap-3 px-4 pt-3">
      <Each of={COLUMNS}>
        {(col) => (
          <View testID={`board-loading-${col().id}`} class="flex-col gap-1">
            <View class="h-8 flex-row items-center gap-2 px-2">
              <View class={`h-[7px] w-[7px] rounded-full ${col().dot}`} />
              <Label tone="faint" medium>{col().title}</Label>
            </View>
            <View class="h-9 rounded-[6px] bg-surface" />
            <View class="h-9 rounded-[6px] bg-surface opacity-60" />
          </View>
        )}
      </Each>
    </View>
  );
}

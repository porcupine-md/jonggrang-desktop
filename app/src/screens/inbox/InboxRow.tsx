// One Inbox row inside a grouped inset card (design/previews/v3/desktop-inbox.png):
// LetterAvatar, bold project + task title, a muted line (agent · machine · what
// happened), status pill / dot, age, › (no model name: the mockup has none). Desktop: actions only on the hovered or
// selected row, right-click menu; a click selects (the pane shows at the right).
// Mobile: tap opens the pane, swipe actions and a long-press menu.
import { signal, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import type { PanEvent } from "nsh";
import type { Store } from "../../store";
import { ActionButton, HarnessIcon, Label, LetterAvatar, StatusIndicator, v3Status } from "../../ui";
import type { ShellApi } from "../types";
import { ageLabel, type InboxRow, isNeedsYou, markRead, toggleRead, togglePin } from "./model";

/** Swipe distances (pt): past SHORT acts, past LONG the long action. */
export const SWIPE_SHORT = 60;
export const SWIPE_LONG = 160;

export interface RowProps {
  store: Store;
  shell: ShellApi;
  row: InboxRow;
  /** Desktop split: this row's pane shows at the right; its actions show. */
  selected: boolean;
  /** The top needs-you row: expands with the question and Yes / No / Open pane. */
  expanded: boolean;
  /** The last row of its card draws no hairline. */
  last: boolean;
  mobile: boolean;
  /** Desktop split view: a click selects instead of opening. */
  onSelect?: (row: InboxRow) => void;
  /** Ticks every 30s so ages stay current. */
  now: number;
}

export const rowId = (r: InboxRow) => `inbox-row-${r.name}`;

/** Opens the row: the agent's pane, or the board for a task. */
export function openRow(store: Store, shell: ShellApi, row: InboxRow, mode?: "tab" | "split"): void {
  if (row.kind === "agent") {
    markRead(store, row);
    shell.open({ kind: "agent", name: row.name, pane: row.pane?.id ?? null, project: row.project, machine: row.machine }, mode);
  } else {
    void store.openTask(row.name).catch(() => {});
    shell.open({ kind: "view", view: "board", project: row.project }, mode);
  }
}

const run = (p: Promise<unknown>) => void p.catch(() => {}); // errors land in store.lastError

export function sendEsc(store: Store, row: InboxRow): void {
  if (row.pane) run(store.paneKeys(row.pane.id, ["esc"]));
}

export function approve(store: Store, row: InboxRow): void {
  if (row.approvalTask) run(store.reviewApprove(row.approvalTask.id));
}

/** The pane asks a yes/no question (last line ends in `(y/n)`, screens.md G3 heuristic). */
export const asksYesNo = (row: InboxRow) => !!row.pane && /\(y\/n\)\s*\??$/i.test(row.detail);

export function rowMenu(store: Store, shell: ShellApi, row: InboxRow): MenuItem[] {
  const can = store.canAct();
  const items: (MenuItem | false)[] = [
    { label: "Open", onSelect: () => openRow(store, shell, row) },
    { label: "Open in New Tab", onSelect: () => openRow(store, shell, row, "tab") },
    { label: "Open as Split", onSelect: () => openRow(store, shell, row, "split") },
    { type: "separator" },
    row.kind === "agent" && { label: row.unread ? "Mark Read" : "Mark Unread", onSelect: () => toggleRead(store, row) },
    row.kind === "agent" && { label: row.bucket === "pinned" ? "Unpin" : "Pin", onSelect: () => togglePin(store, row) },
    can && row.kind === "agent" && !!row.pane && { label: "Send Esc", onSelect: () => sendEsc(store, row) },
    can && !!row.approvalTask && { label: `Approve ${row.approvalTask.id}`, onSelect: () => approve(store, row) },
  ];
  return items.filter((i): i is MenuItem => !!i);
}

/** Hover / selected actions (desktop). */
function Actions(props: RowProps) {
  const r = () => props.row;
  const can = () => props.store.canAct();
  return (
    <View testID={`${rowId(r())}-actions`} class="flex-row items-center gap-1">
      <If when={can() && !!r().approvalTask}>
        <ActionButton testID={`${rowId(r())}-approve`} label="Approve" kind="primary" size="sm" onPress={() => approve(props.store, r())} />
      </If>
      <If when={can() && r().kind === "agent" && !!r().pane && isNeedsYou(r().status)}>
        <ActionButton testID={`${rowId(r())}-esc`} label="Esc" kind="ghost" size="sm" onPress={() => sendEsc(props.store, r())} />
      </If>
      <If when={r().kind === "agent"}>
        <ActionButton testID={`${rowId(r())}-read`} label={r().unread ? "Mark read" : "Mark unread"} kind="ghost" size="sm" onPress={() => toggleRead(props.store, r())} />
      </If>
      <ActionButton testID={`${rowId(r())}-open`} label="Open" kind="ghost" size="sm" onPress={() => openRow(props.store, props.shell, r(), "tab")} />
    </View>
  );
}

/** Status at the right: Needs you / Failed pill, working spinner; a blue dot when unread or done. */
function Status(props: { row: InboxRow }) {
  const r = () => props.row;
  const s = () => v3Status(r().status);
  // A host confirm on the agent's pane needs you whatever the agent's own status.
  const mark = () => (r().bucket === "needs" ? "needs-you" : s());
  const dot = () => r().unread || mark() === "done" || r().kind === "task";
  return (
    <View class="flex-row items-center gap-2">
      <If when={mark() === "needs-you" || mark() === "failed" || mark() === "working"}>
        <StatusIndicator testID={`${rowId(r())}-status`} status={mark()} showIdle={false} />
      </If>
      <If when={dot()}>
        <View testID={r().unread ? `${rowId(r())}-unread` : undefined} accessibilityLabel="unread" class="h-[7px] w-[7px] rounded-full bg-tone-blue" />
      </If>
    </View>
  );
}

/** The top needs-you row's question in a mono box, with Yes / No / Open pane. */
function Question(props: RowProps) {
  const r = () => props.row;
  const can = () => props.store.canAct();
  return (
    <View testID={`${rowId(r())}-question`} class="flex-col gap-2 px-4 pb-3">
      <View class="rounded-[6px] bg-background px-3 py-2">
        <Label testID={`${rowId(r())}-question-text`} class="font-mono" size="sm" tone="text">{r().detail}</Label>
      </View>
      <View class="flex-row items-center gap-2">
        <If when={can() && asksYesNo(r())}>
          <ActionButton testID={`${rowId(r())}-yes`} label="Yes" kind="attention" size={props.mobile ? "lg" : "md"} onPress={() => run(props.store.paneKeys(r().pane!.id, ["y"]))} />
          <ActionButton testID={`${rowId(r())}-no`} label="No" kind="ghost" size={props.mobile ? "lg" : "md"} onPress={() => run(props.store.paneKeys(r().pane!.id, ["n"]))} />
        </If>
        <View class="flex-1" />
        <ActionButton testID={`${rowId(r())}-open-pane`} label="Open pane" trailing="›" kind="ghost" size={props.mobile ? "lg" : "md"} onPress={() => openRow(props.store, props.shell, r())} />
      </View>
    </View>
  );
}

/** The expanded row's line 2 tail: `waiting 1m` (`waiting` without an age). */
export function waitLabel(row: InboxRow, now: number): string {
  const age = ageLabel(row.since, now);
  return age && age !== "now" ? `waiting ${age}` : "waiting";
}

/** One row of a grouped card (desktop and mobile). */
export function Row(props: RowProps) {
  const hover = signal(false);
  const r = () => props.row;
  const dim = () => r().bucket === "idle";
  const sub = () => [r().kind === "agent" ? r().name : r().approvalTask?.assignee ?? "", r().machine ?? ""].filter(Boolean).join(" · ");
  const press = () => {
    if (!props.mobile && props.onSelect) {
      if (r().kind === "agent") markRead(props.store, r());
      props.onSelect(r());
    } else openRow(props.store, props.shell, r());
  };
  const onPanEnd = (e: PanEvent) => {
    if (!props.mobile || e.cancelled) return;
    const dx = e.translation.x;
    if (Math.abs(dx) < SWIPE_SHORT || Math.abs(e.translation.y) > Math.abs(dx)) return;
    const row = r();
    if (dx > 0) {
      if (dx >= SWIPE_LONG && row.kind === "agent") togglePin(props.store, row);
      else if (row.kind === "agent") toggleRead(props.store, row);
    } else if (dx <= -SWIPE_LONG) {
      // Approve when the agent's task is in approval, else open the pane (its composer).
      if (row.approvalTask && props.store.canAct()) approve(props.store, row);
      else openRow(props.store, props.shell, row);
    } else if (props.store.canAct()) {
      sendEsc(props.store, row);
    }
  };
  return (
    <View
      class={`flex-col ${props.expanded ? "bg-raised" : ""} ${props.last ? "" : "border-b border-hairline"}`}
    >
      <View
        testID={rowId(r())}
        role="button"
        accessibilityLabel={`${r().project ?? ""} ${r().title} ${r().detail}`}
        onPress={press}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        onContextMenu={(e) => void Menu.popup(rowMenu(props.store, props.shell, r()), e.pagePosition).catch(() => {})}
        onLongPress={() => {
          if (props.mobile) void Menu.popup(rowMenu(props.store, props.shell, r())).catch(() => {});
        }}
        onPanEnd={onPanEnd}
        class={`flex-row items-center gap-3 px-4 ${props.mobile ? "min-h-14 py-2 active:bg-raised" : "min-h-[52px] py-2 hover:bg-raised"} ${props.selected && !props.expanded ? "bg-raised" : ""} ${dim() ? "opacity-60" : ""}`}
      >
        <LetterAvatar name={r().project ?? r().name} size={props.mobile ? 28 : 28} />
        <View class="flex-1 flex-col">
          <View class="flex-row items-center gap-1.5">
            <If when={r().project}>
              <Label tone="strong" class="font-bold">{r().project!}</Label>
            </If>
            {/* The phone lets a long title take two lines instead of cutting it at a few words. */}
            <Label testID={`${rowId(r())}-title`} class={`flex-1 ${props.mobile ? "line-clamp-2" : ""}`} tone={dim() ? "muted" : "strong"} medium truncate={!props.mobile}>
              {r().title}
            </Label>
          </View>
          <View class="flex-row items-center gap-1">
            <If when={r().harness}>
              <HarnessIcon testID={`${rowId(r())}-harness`} harness={r().harness!} />
            </If>
            <If when={sub()}>
              <Label size="sm" tone="muted">{`${sub()} ·`}</Label>
            </If>
            {/* Expanded: the question box below carries the detail; line 2 says how long it waits. */}
            <Label testID={`${rowId(r())}-detail`} class="flex-1" size="sm" tone="muted" truncate>
              {props.expanded ? waitLabel(r(), props.now) : r().detail}
            </Label>
          </View>
        </View>
        {/* The expanded card shows only Yes / No / Open pane (the menu keeps the rest). */}
        <If when={!props.mobile && !props.expanded && (hover() || props.selected)}>
          <Actions {...props} />
        </If>
        <Status row={r()} />
        <If when={ageLabel(r().since, props.now)}>
          <Label testID={`${rowId(r())}-age`} class="min-w-[28px] text-right" size="sm" tone="faint">{ageLabel(r().since, props.now)}</Label>
        </If>
        <Label tone="faint">›</Label>
      </View>
      <If when={props.expanded}>
        <Question {...props} />
      </If>
    </View>
  );
}

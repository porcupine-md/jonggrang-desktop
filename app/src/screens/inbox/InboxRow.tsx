// One Inbox row (§5.1 desktop, §6.1 mobile). Desktop: hover shows inline
// actions (always shown on the first row), right-click a context menu.
// Mobile: swipe actions and a long-press menu; tap opens the pane.
import { signal, Text, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import type { PanEvent } from "nsh";
import type { Store } from "../../store";
import { Badge, Button, ContextMeter, harnessTone, Mono, StatusGlyph, TaskGlyph, TEXT_SIZE } from "../../ui";
import type { ShellApi } from "../types";
import { ageLabel, type InboxRow, isNeedsYou, markRead, toggleRead, togglePin } from "./model";

/** Swipe distances (pt): past SHORT acts, past LONG the long action. */
export const SWIPE_SHORT = 60;
export const SWIPE_LONG = 160;

export interface RowProps {
  store: Store;
  shell: ShellApi;
  row: InboxRow;
  /** First row of the list: desktop actions always show. */
  first: boolean;
  /** Ticks every 30s so ages stay current. */
  now: number;
}

const rowId = (r: InboxRow) => `inbox-row-${r.name}`;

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
const asksYesNo = (row: InboxRow) => !!row.pane && /\(y\/n\)\s*\??$/i.test(row.detail);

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

function Actions(props: RowProps) {
  const r = () => props.row;
  const can = () => props.store.canAct();
  return (
    <View testID={`${rowId(r())}-actions`} class="flex-row items-center gap-1">
      <If when={can() && asksYesNo(r())}>
        <Button testID={`${rowId(r())}-yes`} label="Yes" size="sm" variant="outline" onPress={() => run(props.store.paneKeys(r().pane!.id, ["y"]))} />
        <Button testID={`${rowId(r())}-no`} label="No" size="sm" variant="outline" onPress={() => run(props.store.paneKeys(r().pane!.id, ["n"]))} />
      </If>
      <If when={can() && !!r().approvalTask}>
        <Button testID={`${rowId(r())}-approve`} label="Approve" size="sm" variant="primary" onPress={() => approve(props.store, r())} />
      </If>
      <If when={can() && r().kind === "agent" && !!r().pane && isNeedsYou(r().status)}>
        <Button testID={`${rowId(r())}-esc`} label="Esc" size="sm" variant="ghost" onPress={() => sendEsc(props.store, r())} />
      </If>
      <If when={r().kind === "agent"}>
        <Button testID={`${rowId(r())}-read`} label={r().unread ? "Mark read" : "Mark unread"} size="sm" variant="ghost" onPress={() => toggleRead(props.store, r())} />
      </If>
      <Button testID={`${rowId(r())}-open`} label="Open" size="sm" variant="ghost" onPress={() => openRow(props.store, props.shell, r())} />
    </View>
  );
}

function Glyph(props: { row: InboxRow; size: "sm" | "base" }) {
  return (
    <If when={props.row.kind === "task"} else={<StatusGlyph status={props.row.status} variant="board" size={props.size} />}>
      <TaskGlyph status="approval" size={props.size} />
    </If>
  );
}

function UnreadDot(props: { row: InboxRow }) {
  return (
    <If when={props.row.unread}>
      <View testID={`${rowId(props.row)}-unread`} accessibilityLabel="unread" class="h-2 w-2 rounded-full bg-unread" />
    </If>
  );
}

/** Desktop / tablet row: one line, inline actions on hover. */
export function DesktopRow(props: RowProps) {
  const hover = signal(false);
  const r = () => props.row;
  const where = () => [r().project, r().machine].filter(Boolean).join(" · ");
  return (
    <View
      testID={rowId(r())}
      role="button"
      accessibilityLabel={`${r().name} ${r().detail}`}
      onPress={() => openRow(props.store, props.shell, r())}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onContextMenu={(e) => void Menu.popup(rowMenu(props.store, props.shell, r()), e.pagePosition).catch(() => {})}
      class="h-9 flex-row items-center gap-3 px-4 hover:bg-accent"
    >
      <View class="w-4 items-center">
        <Glyph row={r()} size="sm" />
      </View>
      <Mono size="sm" tone={r().kind === "task" ? "text" : "agent"} class="w-32" truncate>{r().name}</Mono>
      <Mono size="xs" tone="muted" class="w-32" truncate>{where()}</Mono>
      <Mono testID={`${rowId(r())}-detail`} size="xs" tone="muted" class="flex-1" truncate>{r().detail}</Mono>
      <If when={r().harness}>
        <Badge testID={`${rowId(r())}-harness`} label={r().harness!} tone={harnessTone(r().harness!)} />
      </If>
      <If when={r().meta}>
        <Mono testID={`${rowId(r())}-meta`} size="xs" tone="muted" truncate>{r().meta}</Mono>
      </If>
      <If when={r().contextUsed !== null && r().status === "working"}>
        <ContextMeter used={r().contextUsed!} />
      </If>
      <Mono size="xs" tone="muted">{ageLabel(r().since, props.now)}</Mono>
      <If when={hover() || props.first}>
        <Actions {...props} />
      </If>
      <View class="w-2 items-center">
        <UnreadDot row={r()} />
      </View>
    </View>
  );
}

/** Mobile row: 72pt, two lines, swipe actions (§6.1 table), long press menu. */
export function MobileRow(props: RowProps) {
  const r = () => props.row;
  const onPanEnd = (e: PanEvent) => {
    if (e.cancelled) return;
    const dx = e.translation.x;
    if (Math.abs(dx) < SWIPE_SHORT || Math.abs(e.translation.y) > Math.abs(dx)) return;
    const row = r();
    if (dx > 0) {
      if (dx >= SWIPE_LONG && row.kind === "agent") togglePin(props.store, row);
      else if (row.kind === "agent") toggleRead(props.store, row);
    } else if (dx <= -SWIPE_LONG) {
      // Approve when the agent's task is in approval, else Prompt… (the pane's composer).
      if (row.approvalTask && props.store.canAct()) approve(props.store, row);
      else openRow(props.store, props.shell, row);
    } else if (props.store.canAct()) {
      sendEsc(props.store, row);
    }
  };
  return (
    <View
      testID={rowId(r())}
      role="button"
      accessibilityLabel={`${r().name} ${r().detail}`}
      onPress={() => openRow(props.store, props.shell, r())}
      onLongPress={() => void Menu.popup(rowMenu(props.store, props.shell, r())).catch(() => {})}
      onPanEnd={onPanEnd}
      class="h-[72px] flex-col justify-center gap-1 px-4 border-b border-border active:bg-accent"
    >
      <View class="flex-row items-center gap-2">
        <Glyph row={r()} size="base" />
        <Mono size="base" tone={r().kind === "task" ? "text" : "agent"} bold truncate>{r().name}</Mono>
        <If when={r().project}>
          <Mono size="sm" tone="muted" truncate>{`· ${r().project}`}</Mono>
        </If>
        <View class="flex-1" />
        <If when={r().meta}>
          <Mono testID={`${rowId(r())}-meta`} size="2xs" tone="muted" truncate>{r().meta}</Mono>
        </If>
        <Mono size="xs" tone="muted">{ageLabel(r().since, props.now)}</Mono>
        <UnreadDot row={r()} />
      </View>
      <View class="flex-row items-center gap-2 pl-6">
        <Text testID={`${rowId(r())}-detail`} class={`flex-1 font-mono ${TEXT_SIZE.xs} text-muted-foreground line-clamp-1`}>{r().detail}</Text>
        <If when={r().contextUsed !== null && r().status === "working"}>
          <ContextMeter used={r().contextUsed!} />
        </If>
        <If when={!!r().approvalTask && r().kind === "agent"}>
          <Badge label="◇ approval" tone="review" />
        </If>
      </View>
    </View>
  );
}

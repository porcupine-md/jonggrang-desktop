// Board screen: the v4 kanban (design/v4-SPEC.md §3.3, §3.6) on desktop and
// tablet; the phone keeps the grouped list (README §6.3), a remote control.
import type { ScreenProps } from "../types";
import { KanbanBoard, type KanbanProps } from "./Kanban";
import { BoardListScreen } from "./list";

export { KanbanBoard, type KanbanProps } from "./Kanban";
export { BoardListScreen } from "./list";

/** Board: kanban (desktop, tablet) or the grouped list (phone). `onOpenTask` opens the task drawer. */
export function BoardScreen(props: ScreenProps & Pick<KanbanProps, "onOpenTask" | "openTaskId">) {
  return (
    <If when={props.shell.layout() !== "mobile"} else={<BoardListScreen store={props.store} shell={props.shell} item={props.item} />}>
      <KanbanBoard {...props} />
    </If>
  );
}

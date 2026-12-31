// Placeholder entry for the board screen(s): the shell (src/shell) mounts the
// components below with ScreenProps. The board screen task replaces the bodies;
// keep the export names and props stable.
import { EmptyState } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";

/** Board: the project's tasks and approvals (§5.3, §6.3). */
export function BoardScreen(props: ScreenProps) {
  return <EmptyState testID="screen-board" glyph="▦" title={itemLabel(props.item)} message="Board: the project's tasks and approvals (§5.3, §6.3)." />;
}

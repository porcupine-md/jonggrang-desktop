// Placeholder entry for the panes screen(s): the shell (src/shell) mounts the
// components below with ScreenProps. The panes screen task replaces the bodies;
// keep the export names and props stable.
import { EmptyState } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";

/** Agent view: header, actions, live pane and composer (§4.5, §6.2). */
export function AgentScreen(props: ScreenProps) {
  return <EmptyState testID="screen-panes" glyph="◐" title={itemLabel(props.item)} message="Agent view: header, actions, live pane and composer (§4.5, §6.2)." />;
}

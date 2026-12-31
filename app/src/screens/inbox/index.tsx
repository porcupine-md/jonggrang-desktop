// Placeholder entry for the inbox screen(s): the shell (src/shell) mounts the
// components below with ScreenProps. The inbox screen task replaces the bodies;
// keep the export names and props stable.
import { EmptyState } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";

/** Inbox: every agent that needs you, sorted by urgency (§5.1, §6.1). */
export function InboxScreen(props: ScreenProps) {
  return <EmptyState testID="screen-inbox" glyph="●" title={itemLabel(props.item)} message="Inbox: every agent that needs you, sorted by urgency (§5.1, §6.1)." />;
}

/** Activity feed (§5.2). */
export function ActivityScreen(props: ScreenProps) {
  return <EmptyState testID="screen-activity" glyph="⟳" title={itemLabel(props.item)} message="Activity: the event feed (§5.2)." />;
}

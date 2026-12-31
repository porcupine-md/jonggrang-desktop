// Placeholder entry for the files screen(s): the shell (src/shell) mounts the
// components below with ScreenProps. The files screen task replaces the bodies;
// keep the export names and props stable.
import { EmptyState } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";

/** Files: tree, viewer, diff and git (§5.4, §6.4). */
export function FilesScreen(props: ScreenProps) {
  return <EmptyState testID="screen-files" glyph="▤" title={itemLabel(props.item)} message="Files: tree, viewer, diff and git (§5.4, §6.4)." />;
}

/** Memory browser (§5.5). */
export function MemoryScreen(props: ScreenProps) {
  return <EmptyState testID="screen-memory" glyph="◆" title={itemLabel(props.item)} message="Memory: project memory nodes (§5.5)." />;
}

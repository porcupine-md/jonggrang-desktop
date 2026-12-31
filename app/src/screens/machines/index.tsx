// Placeholder entry for the machines screen(s): the shell (src/shell) mounts the
// components below with ScreenProps. The machines screen task replaces the bodies;
// keep the export names and props stable.
import { EmptyState } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";

/** Machines: paired machines, pairing, machine and project pages (§5.6, §6.5). */
export function MachinesScreen(props: ScreenProps) {
  return <EmptyState testID="screen-machines" glyph="⌂" title={itemLabel(props.item)} message="Machines: paired machines, pairing, machine and project pages (§5.6, §6.5)." />;
}

/** Machine page (item.kind === "machine") and project page (item.kind === "project"). */
export function MachinePage(props: ScreenProps) {
  return <EmptyState testID="screen-machine-page" glyph="⌂" title={itemLabel(props.item)} message="Machine / project page (§5.6)." />;
}

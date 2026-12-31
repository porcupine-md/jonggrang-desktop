// Placeholder entry for overlays (dialogs, sheets, toasts; §4.8, §5.8): the
// shell mounts <Overlays> once over the whole window. The overlays task
// replaces the body; keep the export name and props stable.
import type { Store } from "../../store";
import type { ShellApi } from "../types";

export interface OverlaysProps {
  store: Store;
  shell: ShellApi;
}

/** Window-level overlays: toasts, New Agent/Task dialogs, confirmations. Renders nothing yet. */
export function Overlays(_props: OverlaysProps) {
  return null;
}

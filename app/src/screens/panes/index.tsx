// Agent / shell pane screen (README §4.5 desktop, §6.2 mobile). The shell
// mounts AgentScreen for items of kind "agent"; desktop tabs and splits around
// it are the shell's app-side layout.
import { cleanup, View } from "nsh";
import type { ScreenProps, ShellApi } from "../types";
import { AgentView } from "./AgentView";
import { createPaneController } from "./controller";
import { LivePane } from "./LivePane";
import { Workspace } from "../agent";

export { createPaneController, type PaneController } from "./controller";
export { PaneView, plainTextSource, type PaneSource } from "./PaneView";
export * from "./model";

/**
 * What a host split (src/shell/HostLayout.tsx) adds to the shell for each of
 * its panes. Without them (one pane in a tab, app splits) a pane is focused and
 * expanded.
 */
export interface PaneHostApi extends ShellApi {
  /**
   * Set only by a host split (HostLayout): the pane keeps the one-line v3 AgentView.
   * App splits pass `paneFocused` too but render the v4 Workspace.
   */
  hostSplit?: boolean;
  /** This pane has the focus of its split: only it shows the slim composer. */
  paneFocused?(): boolean;
  /** Its column is too short to read it: only its header line shows. */
  paneCollapsed?(): boolean;
  /** The host's pane id, for the header's tooltip. */
  paneId?: string;
  /** Opens the v4 task drawer at a tab / file (the shell wires it when it has one). */
  openTask?(id: string, opts?: { tab?: string; file?: string }): void;
}

/**
 * Agent view. Desktop and tablet: the v4 workspace (conversation, terminal,
 * rail, split; screens/agent), also inside app splits. A pane of a host split
 * (the shell passes `hostSplit`) keeps the one-line v3 AgentView. Mobile: the live pane (§6.2).
 */
export function AgentScreen(props: ScreenProps) {
  const shell = props.shell as PaneHostApi;
  const hostSplit = shell.hostSplit === true;
  return (
    <View testID="screen-panes" class="flex-1 flex-col bg-background">
      <If
        when={props.shell.layout() === "mobile"}
        else={hostSplit ? <HostSplitPane {...props} /> : <Workspace store={props.store} shell={shell} item={props.item} />}
      >
        <MobilePane {...props} />
      </If>
    </View>
  );
}

function MobilePane(props: ScreenProps) {
  const c = createPaneController(props.store, () => props.item);
  cleanup(c.dispose);
  return <LivePane store={props.store} shell={props.shell} item={props.item} c={c} />;
}

function HostSplitPane(props: ScreenProps) {
  const c = createPaneController(props.store, () => props.item);
  cleanup(c.dispose);
  return <AgentView store={props.store} shell={props.shell} item={props.item} c={c} />;
}

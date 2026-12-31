// Agent / shell pane screen (README §4.5 desktop, §6.2 mobile). The shell
// mounts AgentScreen for items of kind "agent"; desktop tabs and splits around
// it are the shell's app-side layout.
import { cleanup, View } from "nsh";
import type { ScreenProps } from "../types";
import { AgentView } from "./AgentView";
import { createPaneController } from "./controller";
import { LivePane } from "./LivePane";

export { createPaneController, type PaneController } from "./controller";
export { PaneView, plainTextSource, type PaneSource } from "./PaneView";
export * from "./model";

/** Agent view: header, actions, live pane and composer (§4.5, §6.2). */
export function AgentScreen(props: ScreenProps) {
  const c = createPaneController(props.store, () => props.item);
  cleanup(c.dispose);
  return (
    <View testID="screen-panes" class="flex-1 flex-col bg-background">
      <If
        when={props.shell.layout() === "mobile"}
        else={<AgentView store={props.store} shell={props.shell} item={props.item} c={c} />}
      >
        <LivePane store={props.store} shell={props.shell} item={props.item} c={c} />
      </If>
    </View>
  );
}

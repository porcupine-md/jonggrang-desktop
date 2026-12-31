// Renders the screen entry component for a NavItem (src/screens).
import type { Store } from "../store";
import { ActivityScreen } from "../screens/activity";
import {
  AgentScreen,
  BoardScreen,
  FilesScreen,
  InboxScreen,
  MachinePage,
  MachinesScreen,
  MemoryScreen,
  type NavItem,
  type ShellApi,
  type ViewId,
} from "../screens";

export interface ScreenHostProps {
  store: Store;
  shell: ShellApi;
  item: NavItem;
}

export function ScreenHost(props: ScreenHostProps) {
  const view = (v: ViewId) => props.item.kind === "view" && props.item.view === v;
  const kind = (k: NavItem["kind"]) => props.item.kind === k;
  return (
    <>
      <If when={view("inbox")}>
        <InboxScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={view("activity")}>
        <ActivityScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={view("board")}>
        <BoardScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={view("files")}>
        <FilesScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={view("memory")}>
        <MemoryScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={view("machines")}>
        <MachinesScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={kind("machine") || kind("project")}>
        <MachinePage store={props.store} shell={props.shell} item={props.item} />
      </If>
      <If when={kind("agent")}>
        <AgentScreen store={props.store} shell={props.shell} item={props.item} />
      </If>
    </>
  );
}

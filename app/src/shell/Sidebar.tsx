// The source-list sidebar (docs/design/README.md §4.4): Inbox, Activity, then
// Machines > Projects > Agents (and a collapsed Shells group). Used docked on
// desktop and as an overlay on tablet.
import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { Store } from "../store";
import { itemKey, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { activityFeed } from "../screens/activity";
import { ItemContextMenu } from "../screens/overlays";
import { Badge, IconButton, Mono, SourceListHeader, SourceListItem, TEXT_SIZE, type AgentStatus } from "../ui";
import { toastCounts } from "./Toasts";
import { agentEntries, counts, shellPanes, currentProjectName } from "./status";

export interface SidebarProps {
  store: Store;
  /** For the right-click / long-press menus on machine, project, agent and shell rows. */
  shell: ShellApi;
  /** Key of the selected item (highlights its row). */
  selected: string | null;
  open: (item: NavItem, mode?: OpenMode) => void;
  testID?: string;
  class?: string;
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "-");

export function Sidebar(props: SidebarProps) {
  const store = props.store;
  const collapsed = signal<Record<string, boolean>>({});
  const isOpen = (key: string) => !collapsed()[key];
  const toggle = (key: string) => collapsed.set({ ...collapsed(), [key]: isOpen(key) });
  // Shells groups start collapsed (§4.4).
  const shellsOpen = signal<Record<string, boolean>>({});
  const toggleShells = (project: string) => shellsOpen.set({ ...shellsOpen(), [project]: !shellsOpen()[project] });
  const sel = (item: NavItem) => props.selected === itemKey(item);
  /** Right-click / long-press: the item's context menu (§5.8). */
  const ctx = (id: string, item: NavItem, row: JSX.Element) => (
    <ItemContextMenu testID={`ctx-${id}`} store={store} shell={props.shell} item={item}>
      {row}
    </ItemContextMenu>
  );

  const connected = (machine: string) => store.conn().machine === machine && store.online();
  const machineStatus = (machine: string): AgentStatus => {
    if (store.conn().machine !== machine) return "idle";
    const s = store.conn().state;
    if (s === "online") return "done";
    if (s === "connecting") return "working";
    return s === "offline" || s === "revoked" ? "error" : "idle";
  };
  const currentProject = () => currentProjectName(store);

  const openMachine = (name: string) => {
    if (store.conn().machine !== name || !store.online()) store.connect(name).catch(() => {});
    props.open({ kind: "machine", name });
  };
  const openProject = (machine: string, name: string) => {
    if (currentProject() !== name) store.setProject(name).catch(() => {});
    props.open({ kind: "project", name, machine });
  };

  const inbox: NavItem = { kind: "view", view: "inbox" };
  const activity: NavItem = { kind: "view", view: "activity" };
  const feed = activityFeed(store);
  const machinesView: NavItem = { kind: "view", view: "machines" };

  return (
    <View testID={props.testID ?? "sidebar"} class={`flex-col bg-sidebar ${props.class ?? ""}`}>
      <Scroll class="flex-1">
        <View class="flex-col gap-0.5 py-2">
          <InboxItem store={store} selected={sel(inbox)} onPress={() => props.open(inbox)} />
          <SourceListItem
            testID="side-activity"
            icon="⟳"
            label="Activity"
            unread={feed.unseen() > 0 && !sel(activity)}
            selected={sel(activity)}
            onPress={() => props.open(activity)}
          />

          <SourceListHeader
            label="Machines"
            trailing={<IconButton testID="side-pair" icon="＋" label="Pair machine" size="sm" onPress={() => props.open(machinesView)} />}
          />
          <If when={store.machines().length === 0}>
            <SourceListItem testID="side-machines" icon="＋" label="Pair machine" selected={sel(machinesView)} onPress={() => props.open(machinesView)} />
          </If>
          <Each of={store.machines()}>
            {(m) => (
              <View class="flex-col gap-0.5">
                {ctx(
                  `machine-${slug(m().name)}`,
                  { kind: "machine", name: m().name },
                  <SourceListItem
                    testID={`side-machine-${slug(m().name)}`}
                    label={m().name}
                    status={machineStatus(m().name)}
                    detail={m().mode !== "full" ? m().mode : undefined}
                    expanded={connected(m().name) ? isOpen(`m:${m().name}`) : undefined}
                    onToggle={() => toggle(`m:${m().name}`)}
                    selected={sel({ kind: "machine", name: m().name })}
                    onPress={() => openMachine(m().name)}
                  />,
                )}
                <If when={connected(m().name) && isOpen(`m:${m().name}`)}>
                  <Each of={store.projects()}>
                    {(p) => (
                      <View class="flex-col gap-0.5">
                        {ctx(
                          `project-${slug(p().name)}`,
                          { kind: "project", name: p().name, machine: m().name },
                          <SourceListItem
                            testID={`side-project-${slug(p().name)}`}
                            depth={1}
                            icon={p().running ? "▸" : "○"}
                            label={p().running ? p().name : `${p().name} (stopped)`}
                            count={p().name === currentProject() ? store.reviews().length || undefined : undefined}
                            countTone="review"
                            expanded={p().name === currentProject() ? isOpen(`p:${p().name}`) : undefined}
                            onToggle={() => toggle(`p:${p().name}`)}
                            selected={sel({ kind: "project", name: p().name, machine: m().name })}
                            onPress={() => openProject(m().name, p().name)}
                          />,
                        )}
                        <If when={p().name === currentProject() && isOpen(`p:${p().name}`)}>
                          <Each of={agentEntries(store)}>
                            {(a) => ctx(
                              `agent-${slug(a().name)}`,
                              { kind: "agent", name: a().name, pane: a().pane?.id ?? null, project: p().name, machine: m().name },
                              <SourceListItem
                                testID={`side-agent-${slug(a().name)}`}
                                depth={2}
                                label={a().name}
                                status={a().status}
                                unread={a().pane ? store.unread().includes(a().pane!.id) : false}
                                selected={sel({ kind: "agent", name: a().name, project: p().name, machine: m().name })}
                                onPress={() =>
                                  props.open({ kind: "agent", name: a().name, pane: a().pane?.id ?? null, project: p().name, machine: m().name })
                                }
                              />,
                            )}
                          </Each>
                          <If when={shellPanes(store).length > 0}>
                            <SourceListItem
                              testID="side-shells"
                              depth={2}
                              icon="$"
                              label={`Shells (${shellPanes(store).length})`}
                              expanded={!!shellsOpen()[p().name]}
                              onToggle={() => toggleShells(p().name)}
                              onPress={() => toggleShells(p().name)}
                            />
                            <If when={shellsOpen()[p().name]}>
                              <Each of={shellPanes(store)}>
                                {(s) => ctx(
                                  `shell-${slug(s().id)}`,
                                  { kind: "agent", name: s().title ?? s().id, pane: s().id, project: p().name, machine: m().name },
                                  <SourceListItem
                                    testID={`side-shell-${slug(s().id)}`}
                                    depth={3}
                                    icon="$"
                                    label={s().title ?? s().id}
                                    selected={sel({ kind: "agent", name: s().title ?? s().id, pane: s().id, project: p().name, machine: m().name })}
                                    onPress={() =>
                                      props.open({ kind: "agent", name: s().title ?? s().id, pane: s().id, project: p().name, machine: m().name })
                                    }
                                  />,
                                )}
                              </Each>
                            </If>
                          </If>
                        </If>
                      </View>
                    )}
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}

/** The Inbox row: a source-list item with a needs-you count and a done (unread) count. */
function InboxItem(props: { store: Store; selected: boolean; onPress: () => void }) {
  const needs = () => counts(props.store).needs;
  const done = () => toastCounts(props.store).done;
  return (
    <BaseButton
      testID="side-inbox"
      selected={props.selected}
      onPress={props.onPress}
      accessibilityLabel="Inbox"
      class="group mx-2 flex-col rounded-(--radius) px-2 py-0.5 hover:bg-sidebar-accent/50 selected:bg-sidebar-accent"
      style={{ marginLeft: 8 }}
    >
      <View class="h-6 flex-row items-center gap-1.5">
        <Mono tone="muted">●</Mono>
        <Text class={`flex-1 ${TEXT_SIZE.sm} text-sidebar-foreground line-clamp-1 group-selected:font-semibold`}>Inbox</Text>
        <If when={needs() > 0}>
          <Badge testID="side-inbox-needs" label={String(needs())} tone="error" variant="solid" />
        </If>
        <If when={done() > 0}>
          <Badge testID="side-inbox-done" label={`✔${done()}`} tone="ok" variant="solid" />
        </If>
      </View>
    </BaseButton>
  );
}

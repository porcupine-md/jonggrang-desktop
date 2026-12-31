// The v3 sidebar (design/previews/v3/desktop-main.png): Inbox / Board / Files,
// then Spaces grouped by machine (small grey label, project rows with a letter
// avatar and branch · count), then the connected project's Agents at the
// bottom (harness, name, task, status, age). Docked on desktop, an overlay on
// tablet.
import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { Store } from "../store";
import { itemKey, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { ItemContextMenu } from "../screens/overlays";
import { AgentRow, Icon, type IconName, IconButton, Label, Pill, ProjectRow, SidebarRow, v3Status, V3_RADIUS } from "../ui";
import { toastCounts } from "./Toasts";
import { agentAge, agentEntries, agentTaskTitle, counts, currentBranch, currentProjectName, harnessOf, shellPanes } from "./status";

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

/** A small leading drawn icon for the nav rows (Inbox, Board, Files). */
function NavIcon(props: { icon: IconName; testID?: string }) {
  return <Icon testID={props.testID} name={props.icon} size={16} tone="muted" />;
}

/** A small leading text glyph (shell `$`). */
function NavGlyph(props: { glyph: string }) {
  return (
    <View class="h-4 w-4 items-center justify-center">
      <Label size="sm" tone="muted">{props.glyph}</Label>
    </View>
  );
}

export function Sidebar(props: SidebarProps) {
  const store = props.store;
  const shellsOpen = signal(false);
  const sel = (item: NavItem) => props.selected === itemKey(item);
  /** Right-click / long-press: the item's context menu (§5.8). */
  const ctx = (id: string, item: NavItem, row: JSX.Element) => (
    <ItemContextMenu testID={`ctx-${id}`} store={store} shell={props.shell} item={item}>
      {row}
    </ItemContextMenu>
  );

  const connected = (machine: string) => store.conn().machine === machine && store.online();
  const currentProject = () => currentProjectName(store);
  const machine = () => store.conn().machine;

  const openMachine = (name: string) => {
    if (store.conn().machine !== name || !store.online()) store.connect(name).catch(() => {});
    props.open({ kind: "machine", name });
  };
  const openProject = (m: string, name: string) => {
    if (currentProject() !== name) store.setProject(name).catch(() => {});
    props.open({ kind: "project", name, machine: m });
  };
  /** `main · 6` for the connected project (branch when known, agent count); nothing we don't know. */
  const projectMeta = (name: string) => {
    if (name !== currentProject()) return undefined;
    const n = agentEntries(store).length;
    return [currentBranch(store), String(n)].filter(Boolean).join(" · ");
  };
  const agentItem = (name: string, pane: string | null): NavItem => ({ kind: "agent", name, pane, project: currentProject(), machine: machine() });

  const inbox: NavItem = { kind: "view", view: "inbox" };
  const board: NavItem = { kind: "view", view: "board" };
  const files: NavItem = { kind: "view", view: "files" };
  const machinesView: NavItem = { kind: "view", view: "machines" };

  return (
    <View testID={props.testID ?? "sidebar"} class={`flex-col bg-sidebar ${props.class ?? ""}`}>
      <Scroll class="flex-1">
        <View class="flex-col gap-0.5 px-2 py-2">
          <InboxRow store={store} selected={sel(inbox)} onPress={() => props.open(inbox)} />
          <SidebarRow testID="side-board" label="Board" leading={<NavIcon testID="side-board-icon" icon="kanban" />} selected={sel(board)} onPress={() => props.open(board)} />
          <SidebarRow testID="side-files" label="Files" leading={<NavIcon testID="side-files-icon" icon="file" />} selected={sel(files)} onPress={() => props.open(files)} />

          <View class="mt-4 h-6 flex-row items-center justify-between px-2">
            <Label size="sm" tone="muted" medium>Spaces</Label>
            <IconButton testID="side-pair" icon="plus" label="Pair machine" size="sm" onPress={() => props.open(machinesView)} />
          </View>
          <If when={store.machines().length === 0}>
            <SidebarRow testID="side-machines" label="Pair a machine" leading={<NavIcon icon="plus" />} selected={sel(machinesView)} onPress={() => props.open(machinesView)} />
          </If>
          <Each of={store.machines()}>
            {(m) => (
              <View class="flex-col gap-0.5">
                {ctx(
                  `machine-${slug(m().name)}`,
                  { kind: "machine", name: m().name },
                  <BaseButton
                    testID={`side-machine-${slug(m().name)}`}
                    accessibilityLabel={m().name}
                    selected={sel({ kind: "machine", name: m().name })}
                    onPress={() => openMachine(m().name)}
                    class={`mt-1 h-6 flex-row items-center gap-1.5 px-2 ${V3_RADIUS.row} hover:bg-surface`}
                  >
                    <Label size="sm" tone="faint" medium>{m().name}</Label>
                    <If when={m().mode !== "full"}>
                      <Label size="sm" tone="faint">{`· ${m().mode}`}</Label>
                    </If>
                    <If when={store.conn().machine === m().name && !store.online()}>
                      <Label size="sm" tone="faint">· offline</Label>
                    </If>
                  </BaseButton>,
                )}
                <If when={connected(m().name)}>
                  <Each of={store.projects()}>
                    {(p) =>
                      ctx(
                        `project-${slug(p().name)}`,
                        { kind: "project", name: p().name, machine: m().name },
                        <ProjectRow
                          testID={`side-project-${slug(p().name)}`}
                          name={p().name}
                          meta={p().running ? projectMeta(p().name) : "stopped"}
                          selected={sel({ kind: "project", name: p().name, machine: m().name })}
                          onPress={() => openProject(m().name, p().name)}
                        />,
                      )
                    }
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>

      <If when={store.online() && (agentEntries(store).length > 0 || shellPanes(store).length > 0)}>
        <View testID="side-agents" class="flex-col border-t border-hairline">
          <View class="h-8 flex-row items-center gap-1.5 px-4">
            <Label size="sm" tone="muted" medium>Agents</Label>
            <Label class="flex-1" size="sm" tone="faint" truncate>{currentProject() ?? ""}</Label>
            <Label size="sm" tone="faint">{String(agentEntries(store).length)}</Label>
          </View>
          <View class="flex-col gap-0.5 px-2 pb-2">
              <Each of={agentEntries(store)}>
                {(a) =>
                  ctx(
                    `agent-${slug(a().name)}`,
                    agentItem(a().name, a().pane?.id ?? null),
                    <AgentRow
                      testID={`side-agent-${slug(a().name)}`}
                      name={a().name}
                      harness={harnessOf(a().agent) ?? undefined}
                      task={agentTaskTitle(store, a().agent) ?? a().role ?? undefined}
                      status={v3Status(a().status)}
                      age={agentAge(a().agent) || undefined}
                      selected={sel(agentItem(a().name, a().pane?.id ?? null))}
                      onPress={() => props.open(agentItem(a().name, a().pane?.id ?? null))}
                    />,
                  )
                }
              </Each>
              <If when={shellPanes(store).length > 0}>
                <SidebarRow
                  testID="side-shells"
                  label={`Shells (${shellPanes(store).length})`}
                  leading={<NavIcon icon={shellsOpen() ? "chevron-down" : "chevron"} />}
                  onPress={() => shellsOpen.set(!shellsOpen())}
                />
                <If when={shellsOpen()}>
                  <Each of={shellPanes(store)}>
                    {(s) =>
                      ctx(
                        `shell-${slug(s().id)}`,
                        agentItem(s().title ?? s().id, s().id),
                        <SidebarRow
                          testID={`side-shell-${slug(s().id)}`}
                          label={s().title ?? s().id}
                          leading={<NavGlyph glyph="$" />}
                          selected={sel(agentItem(s().title ?? s().id, s().id))}
                          onPress={() => props.open(agentItem(s().title ?? s().id, s().id))}
                        />,
                      )
                    }
                  </Each>
                </If>
              </If>
          </View>
        </View>
      </If>
    </View>
  );
}

/** The Inbox row: needs-you count (red pill) and finished-unread count (blue pill). */
function InboxRow(props: { store: Store; selected: boolean; onPress: () => void }) {
  const needs = () => counts(props.store).needs;
  const done = () => toastCounts(props.store).done;
  return (
    <BaseButton
      testID="side-inbox"
      selected={props.selected}
      onPress={props.onPress}
      accessibilityLabel="Inbox"
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <NavIcon testID="side-inbox-icon" icon="tray" />
      <Label class="flex-1" tone={props.selected ? "strong" : "text"} truncate>Inbox</Label>
      <If when={done() > 0}>
        <Pill testID="side-inbox-done" label={`${done()} done`} tone="blue" />
      </If>
      <If when={needs() > 0}>
        <View testID="side-inbox-needs" accessibilityLabel={`${needs()} need you`} class="h-[18px] min-w-[18px] items-center justify-center rounded-full bg-tone-red px-1">
          <Text class="font-sans text-[11px] leading-[14px] font-bold text-white">{String(needs())}</Text>
        </View>
      </If>
    </BaseButton>
  );
}

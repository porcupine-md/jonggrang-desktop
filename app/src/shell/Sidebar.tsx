// The v3 sidebar (design/previews/v3/desktop-main.png): Inbox / Board / Files,
// then Spaces grouped by machine (small grey label, project rows with a letter
// avatar and branch · count), then the connected project's Agents at the
// bottom (harness, name, task, status, age). Docked on desktop (288 wide), an
// overlay on tablet. Machines that are not connected list the projects seen on
// them before (kept in Storage), dimmed, with "no agents".
import { effect, Scroll, signal, Storage, untracked, View, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { Machine, Store } from "../store";
import { itemKey, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { ItemContextMenu } from "../screens/overlays";
import { HarnessIcon, Icon, type IconName, IconButton, Label, ProjectRow, SidebarRow, StatusIndicator, v3Status, V3_RADIUS, type V3Status } from "../ui";
import { CountBadge } from "./CountBadge";
import { agentAge, agentEntries, agentTaskTitle, counts, currentBranch, currentProjectName, harnessOf, projectAgents, shellPanes } from "./status";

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

/** The docked sidebar's default width (design/previews/v3/desktop-main.png). */
export const SIDEBAR_WIDTH = 288;

// ---------------------------------------------------------------- known spaces

/** The small transport tag of a machine row: SSH, Local, LAN (lite) or Tunnel (iroh), as Machines names them. */
export const transportTag = (m: Machine): string | null => {
  const k = m.kind ?? m.transport;
  return k === "ssh" ? "SSH" : k === "local" ? "Local" : k === "lite" ? "LAN" : k === "iroh" ? "Tunnel" : null;
};

/** The connected machine's projects in sidebar order: with running agents (or open) first, the idle rest under "More". */
export function sortProjects<P extends { name: string; path?: string }>(projects: P[], agents: (p: P) => number, current: string | null): { active: P[]; idle: P[] } {
  const active: P[] = [];
  const idle: P[] = [];
  for (const p of projects) (agents(p) > 0 || p.name === current ? active : idle).push(p);
  active.sort((a, b) => (b.name === current ? 1 : 0) - (a.name === current ? 1 : 0) || agents(b) - agents(a) || a.name.localeCompare(b.name));
  idle.sort((a, b) => a.name.localeCompare(b.name));
  return { active, idle };
}

/** A project seen on a machine: its name and the last branch we saw it on. */
export interface KnownProject {
  name: string;
  branch?: string | null;
}

/** Storage key of the projects seen per machine. */
export const KNOWN_SPACES_KEY = "jonggrang.sidebar.spaces";

/** Projects seen per machine name (this run, plus what Storage had). */
export const knownSpaces = signal<Record<string, KnownProject[]>>({});
let spacesLoaded: Promise<void> | undefined;

function loadKnownSpaces(): Promise<void> {
  spacesLoaded ??= Storage.getItem(KNOWN_SPACES_KEY).then(
    (v) => {
      try {
        const stored = typeof v === "string" ? (JSON.parse(v) as Record<string, KnownProject[]>) : null;
        // What this run saw wins over the stored copy.
        if (stored && typeof stored === "object") knownSpaces.set({ ...stored, ...knownSpaces() });
      } catch {
        // A bad stored value is ignored and overwritten on the next save.
      }
    },
    () => undefined,
  );
  return spacesLoaded;
}

/** Records `machine`'s projects (keeping branches seen before) and persists the map when it changed. */
export function rememberSpaces(machine: string, projects: KnownProject[]) {
  const all = knownSpaces();
  const before = all[machine] ?? [];
  const next = projects.map((p) => ({ name: p.name, branch: p.branch ?? before.find((b) => b.name === p.name)?.branch ?? null }));
  if (JSON.stringify(before) === JSON.stringify(next)) return;
  const map = { ...all, [machine]: next };
  knownSpaces.set(map);
  Storage.setItem(KNOWN_SPACES_KEY, JSON.stringify(map)).catch(() => undefined);
}

// ---------------------------------------------------------------- agent rows

/** Rough Inter 13px advance, for deciding whether a status pill leaves the task room. */
const CHAR_W = 6.8;
/** Row chrome besides name, task and status: row padding, avatar, gaps, age. */
const ROW_FIXED = 16 + 16 + 8 + 8 + 8 + 8 + 22;
const PILL_W: Partial<Record<V3Status, number>> = { "needs-you": 66, failed: 46 };

/**
 * Whether an agent footer row should show its Needs you / Failed pill as a dot:
 * when, at sidebar width `width`, the pill would cut the task title below
 * about 8 characters (less when the task is shorter).
 */
export function compactStatus(width: number, name: string, task: string | undefined, status: V3Status): boolean {
  const pill = PILL_W[status];
  if (!pill || !task) return false;
  const room = width - 16 - ROW_FIXED - name.length * CHAR_W - pill;
  return room < Math.min(task.length, 8) * CHAR_W;
}

const DOT_BG: Partial<Record<V3Status, string>> = { "needs-you": "bg-tone-amber", failed: "bg-tone-red" };

/** An agent footer row: harness, name, task (gets the room), status (pill, or a dot when narrow), age. Idle = muted, still readable. */
function SideAgentRow(props: {
  name: string;
  harness?: string;
  task?: string;
  status: V3Status;
  age?: string;
  width: number;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  const idle = () => props.status === "idle";
  const compact = () => compactStatus(props.width, props.name, props.task, props.status);
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.name}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <HarnessIcon testID={`${props.testID}-avatar`} harness={props.harness} name={props.name} />
      <Label tone={idle() ? "text" : "strong"} medium>{props.name}</Label>
      <Label class="flex-1" tone="muted" truncate>{props.task ?? ""}</Label>
      <If
        when={compact()}
        else={<StatusIndicator testID={`${props.testID}-status`} status={props.status} showIdle={false} />}
      >
        <View testID={`${props.testID}-status-dot`} accessibilityLabel={props.status === "failed" ? "Failed" : "Needs you"} class={`h-[7px] w-[7px] rounded-full ${DOT_BG[props.status] ?? ""}`} />
      </If>
      <If when={props.age}>
        <Label size="sm" tone="faint">{props.age!}</Label>
      </If>
    </BaseButton>
  );
}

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
  /** Sidebar width, for the agent rows' pill-or-dot choice. */
  const width = signal(SIDEBAR_WIDTH);
  loadKnownSpaces();
  // Remember the connected machine's projects (and the current branch) for when it is offline.
  effect(() => {
    const m = machine();
    if (!m || !store.online()) return;
    const projects = store.projects();
    if (projects.length === 0) return;
    const cur = currentProject();
    const branch = currentBranch(store);
    untracked(() => rememberSpaces(m, projects.map((p) => ({ name: p.name, branch: p.name === cur ? branch : undefined }))));
  });
  // The current project's branch for "main · 6" on every screen (not only after Machines or Files read it).
  const gitAsked = new Set<string>();
  effect(() => {
    const m = machine();
    const cur = currentProject();
    if (!m || !cur || !store.online() || store.gitStatus()) return;
    const key = `${m}/${cur}`;
    if (gitAsked.has(key)) return;
    gitAsked.add(key);
    untracked(() => void store.refreshGit().catch(() => {}));
  });
  /** The machine's last known branch of `name`. */
  const knownBranch = (m: string, name: string) => knownSpaces()[m]?.find((p) => p.name === name)?.branch ?? null;
  /** `main · 6` for every project: branch (current, else last seen) and agent count. */
  const projectMeta = (m: string, name: string) => {
    const current = name === currentProject();
    const n = current ? agentEntries(store).length : projectAgents(store, name);
    const branch = current ? (currentBranch(store) ?? knownBranch(m, name)) : knownBranch(m, name);
    return [branch, String(n)].filter(Boolean).join(" · ");
  };
  /** Projects to list under a machine that is not connected. */
  const offlineProjects = (m: string) => (connected(m) ? [] : (knownSpaces()[m] ?? []));
  /** Agents per project (the open one: its team; others: their team_status read, else agent panes). */
  const agentsOf = (p: { name: string }) => (p.name === currentProject() ? agentEntries(store).length : projectAgents(store, p.name));
  const groups = () => sortProjects(store.projects(), agentsOf, currentProject());
  /** Machines whose project list the user folded. */
  const folded = signal<Record<string, boolean>>({});
  /** Machines whose idle "More" group is open. */
  const moreOpen = signal<Record<string, boolean>>({});
  const toggleMore = (m: string) => moreOpen.set({ ...moreOpen(), [m]: !moreOpen()[m] });
  const projectRow = (m: string, p: { name: string; path?: string }) =>
    ctx(
      `project-${slug(p.name)}`,
      { kind: "project", name: p.name, machine: m },
      <ProjectRow
        testID={`side-project-${slug(p.name)}`}
        name={p.name}
        meta={projectMeta(m, p.name)}
        selected={sel({ kind: "project", name: p.name, machine: m })}
        onPress={() => openProject(m, p.name)}
      />,
    );
  const agentItem = (name: string, pane: string | null): NavItem => ({ kind: "agent", name, pane, project: currentProject(), machine: machine() });

  const inbox: NavItem = { kind: "view", view: "inbox" };
  const board: NavItem = { kind: "view", view: "board" };
  const files: NavItem = { kind: "view", view: "files" };
  const machinesView: NavItem = { kind: "view", view: "machines" };

  return (
    <View testID={props.testID ?? "sidebar"} class={`flex-col bg-sidebar ${props.class ?? ""}`} onLayout={(e) => width.set(e.bounds.size.width)}>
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
                <View class="mt-1 flex-row items-center">
                  <BaseButton
                    testID={`side-fold-${slug(m().name)}`}
                    accessibilityLabel={folded()[m().name] ? `Show ${m().name}'s projects` : `Hide ${m().name}'s projects`}
                    onPress={() => folded.set({ ...folded(), [m().name]: !folded()[m().name] })}
                    class={`h-6 w-5 items-center justify-center ${V3_RADIUS.row} hover:bg-surface`}
                  >
                    <Icon name={folded()[m().name] ? "chevron" : "chevron-down"} size={12} tone="faint" />
                  </BaseButton>
                  {ctx(
                    `machine-${slug(m().name)}`,
                    { kind: "machine", name: m().name },
                    <BaseButton
                      testID={`side-machine-${slug(m().name)}`}
                      accessibilityLabel={m().name}
                      selected={sel({ kind: "machine", name: m().name })}
                      onPress={() => openMachine(m().name)}
                      class={`h-6 flex-1 flex-row items-center gap-1.5 px-1 ${V3_RADIUS.row} hover:bg-surface`}
                    >
                      <View
                        testID={`side-machine-${slug(m().name)}-dot`}
                        accessibilityLabel={connected(m().name) ? "Online" : store.conn().machine === m().name ? "Offline" : "Not connected"}
                        class={`h-[7px] w-[7px] rounded-full ${connected(m().name) ? "bg-tone-green" : store.conn().machine === m().name ? "bg-tone-amber" : "bg-faint"}`}
                      />
                      <Label size="sm" tone="muted" medium truncate>{m().name}</Label>
                      <If when={transportTag(m())}>
                        <View class="rounded-[4px] bg-surface px-1">
                          <Label testID={`side-machine-${slug(m().name)}-tag`} size="sm" tone="faint">{transportTag(m())!}</Label>
                        </View>
                      </If>
                      <If when={m().mode === "read-only"}>
                        <Label testID={`side-machine-${slug(m().name)}-mode`} size="sm" tone="faint">read-only</Label>
                      </If>
                    </BaseButton>,
                  )}
                </View>
                <If when={!folded()[m().name]}>
                  <View testID={`side-projects-${slug(m().name)}`} class="flex-col gap-0.5 pl-3">
                    <If when={connected(m().name)}>
                      <Each of={groups().active} key={(p) => p.path ?? p.name}>
                        {(p) => projectRow(m().name, p())}
                      </Each>
                      <If when={groups().idle.length > 0}>
                        <SidebarRow
                          testID={`side-more-${slug(m().name)}`}
                          label={`More (${groups().idle.length})`}
                          leading={<NavIcon icon={moreOpen()[m().name] ? "chevron-down" : "chevron"} />}
                          onPress={() => toggleMore(m().name)}
                        />
                        <If when={moreOpen()[m().name]}>
                          <View class="flex-col gap-0.5 pl-3">
                            <Each of={groups().idle} key={(p) => p.path ?? p.name}>
                              {(p) => projectRow(m().name, p())}
                            </Each>
                          </View>
                        </If>
                      </If>
                    </If>
                    {/* Not connected: the projects seen there before, with no live counts: folded under More. */}
                    <If when={offlineProjects(m().name).length > 0}>
                      <SidebarRow
                        testID={`side-more-${slug(m().name)}`}
                        label={`Seen before (${offlineProjects(m().name).length})`}
                        leading={<NavIcon icon={moreOpen()[m().name] ? "chevron-down" : "chevron"} />}
                        onPress={() => toggleMore(m().name)}
                      />
                      <If when={moreOpen()[m().name]}>
                        <View class="flex-col gap-0.5 pl-3">
                          <Each of={offlineProjects(m().name)}>
                          {(p) =>
                            ctx(
                              `project-${slug(m().name)}-${slug(p().name)}`,
                              { kind: "project", name: p().name, machine: m().name },
                              <View>
                                <ProjectRow
                                  testID={`side-known-${slug(m().name)}-${slug(p().name)}`}
                                  name={p().name}
                                  meta={p().branch ? `${p().branch} — no agents` : "no agents"}
                                  onPress={() => {
                                    store.connect(m().name, p().name).catch(() => {});
                                    props.open({ kind: "project", name: p().name, machine: m().name });
                                  }}
                                />
                              </View>,
                            )
                          }
                          </Each>
                        </View>
                      </If>
                    </If>
                  </View>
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
                    <SideAgentRow
                      testID={`side-agent-${slug(a().name)}`}
                      name={a().name}
                      harness={harnessOf(a().agent) ?? undefined}
                      task={agentTaskTitle(store, a().agent) ?? a().role ?? undefined}
                      status={v3Status(a().status)}
                      age={agentAge(a().agent) || undefined}
                      width={width()}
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

/** The Inbox row: the needs-you count as a solid red circle (done-unseen is the blue dot on Inbox rows). */
function InboxRow(props: { store: Store; selected: boolean; onPress: () => void }) {
  const needs = () => counts(props.store).needs;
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
      <If when={needs() > 0}>
        <CountBadge testID="side-inbox-needs" n={needs()} label="need you" />
      </If>
    </BaseButton>
  );
}

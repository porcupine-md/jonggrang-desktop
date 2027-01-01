// The v4 sidebar (design/v4-SPEC.md §1, design/previews/v4/01-agent-workspace.png).
// One window is one project on one machine, and the sidebar is always there:
//   1. top row: search (palette) and the sidebar toggle (room for the macOS window controls);
//   2. project switcher: letter avatar, project, `machine › path · branch`. It opens the list
//      of machines › projects (projects with no agents fold under "More");
//   3. nav: Board ⌘⇧B, Agents ⌘⇧A, Inbox ⌘⇧I with the amber attention count;
//   4. "Agents" with + (agent_add), then agent rows (⌘1…⌘9): harness, name, task id (`role ·
//      task` for non-workers), the §2 status mark, then the last activity line (last tool call,
//      "Waiting on <dep>"; amber when it needs you, red when it failed) and the red count of
//      what needs you, else the blue new-output dot, else the age;
//   5. footer: connection dot, machine, transport · latency, and settings (the Machines view).
// Docked on desktop, an overlay on tablet. Machines that are not connected list the projects
// seen on them before (kept in Storage).
import { effect, Scroll, signal, Storage, Text, untracked, View, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { liveAgents, type AgentState, type AgentView, type Machine, type Store } from "../store";
import { itemKey, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { agentOrder, canNewShell, ItemContextMenu, newShellLabel, openNewShell, shellName, shellPanes, shellSubtitle } from "../screens/overlays";
import { ConfirmDialog, type ConfirmSpec, HarnessIcon, Icon, type IconName, IconButton, Label, LetterAvatar, Pill, ProjectRow, SidebarRow, V3_RADIUS, type V3Tone } from "../ui";
import { CountBadge } from "./CountBadge";
import { SHORTCUTS, shortcutLabel } from "./menu";
import {
  agentAge,
  agentAttention,
  currentBranch,
  currentProjectName,
  currentProjectRecord,
  idleActivity,
  middleTruncate,
  projectAgents,
  roleTask,
  transportDetail,
} from "./status";

export interface SidebarProps {
  store: Store;
  /** For the right-click / long-press menus on machine, project, agent and shell rows. */
  shell: ShellApi;
  /** Key of the selected item (highlights its row). */
  selected: string | null;
  open: (item: NavItem, mode?: OpenMode) => void;
  /** Agents nav (⌘⇧A): opens the last selected agent, else the first. */
  openAgents?: () => void;
  /** Top row: hide the sidebar. Omitted: no toggle (tablet overlay). */
  onToggleSidebar?: () => void;
  /** Linux: the ☰ application menu (there is no toolbar on desktop). */
  onMenu?: () => void;
  /** "Connect another machine" in the project switcher: back to First run. */
  onConnectAnother?: () => void;
  /** macOS: leave room for the native window controls. */
  windowControls?: boolean;
  testID?: string;
  class?: string;
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "-");

/** The docked sidebar's width (design/previews/v4/01-agent-workspace.png). */
export const SIDEBAR_WIDTH = 264;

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

/** `/home/me/code/app` → `~/code/app` (the switcher's second line). */
export function shortPath(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.replace(/^\/(home|Users)\/[^/]+(?=\/|$)/, "~");
}

// ---------------------------------------------------------------- agent rows

/** Sidebar order (v6 F5): the lead, then workers by name, reviewers last. Stable: an agent's state
 * is its badge, never a sort key, so a row never moves between a look and a click. One source with
 * the palette (overlays agentOrder), so ⌘1…⌘9 and the keycaps agree. */
export const sortAgentViews = (views: AgentView[]): AgentView[] => agentOrder(views);

/** The §2 label of a state (accessibility, tests). */
export const STATE_LABEL: Record<AgentState, string> = {
  "needs-you": "Needs you",
  failed: "Failed",
  blocked: "Blocked",
  working: "Working",
  idle: "Idle",
  done: "Done",
};

const STATE_DOT: Partial<Record<AgentState, string>> = {
  "needs-you": "bg-tone-amber",
  failed: "bg-tone-red",
  blocked: "bg-tone-violet",
  done: "bg-tone-green",
};

/** The §2 mark of an agent row: spinner arc (working), hollow dot (idle), else a filled dot in the state's colour. */
export function StateMark(props: { state: AgentState; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={STATE_LABEL[props.state]} class="h-3 w-3 items-center justify-center">
      <If when={props.state === "working"}>
        <View
          class="h-[10px] w-[10px] rounded-full border-[1.5px] border-tone-blue/25 border-t-tone-blue"
          style={{ animationName: "spin", animationDuration: 900, animationIterationCount: "infinite", animationTimingFunction: "linear", animationFrameRate: 30 }}
        />
      </If>
      <If when={props.state === "idle"}>
        <View class="h-[7px] w-[7px] rounded-full border border-faint" />
      </If>
      <If when={STATE_DOT[props.state]}>
        <View class={`h-[7px] w-[7px] rounded-full ${STATE_DOT[props.state] ?? ""}`} />
      </If>
    </View>
  );
}

/** Tone of the activity line: amber when it needs you, red when it failed, else faint. */
export const activityTone = (s: AgentState): V3Tone => (s === "needs-you" ? "amber" : s === "failed" ? "red" : "faint");

/** What the second line says when the store has no activity line (by state, then role). */
const fallbackActivity = (v: AgentView): string => idleActivity(v.state, v.role, v.task);

/** Age of the agent's last output (else the team's last_seen): `now`, `4m`, `2h`. */
function ageOf(v: AgentView, lastSeen: unknown, now = Date.now()): string {
  if (v.lastOutputAt) {
    const s = Math.max(0, Math.round((now - v.lastOutputAt) / 1000));
    return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
  }
  return agentAge({ name: v.name, last_seen: lastSeen } as never, now);
}

/** An agent row: harness, name, task id (role for non-workers), status mark; then the activity line and unread dot or age. */
function SideAgentRow(props: { store: Store; view: AgentView; index: number; selected: boolean; onPress: () => void; testID: string }) {
  const v = () => props.view;
  const sub = () => {
    const role = v().role && v().role !== "worker" ? v().role : null;
    const task = roleTask(props.store, v().name, v().role, v().task?.id ?? null);
    return [role, task].filter(Boolean).join(" · ") || (v().role ?? "");
  };
  /** What needs the user from this agent (asks, confirms, reviews, a failed gate). */
  const count = () => agentAttention(props.store.attention(), v().name);
  const activity = () => v().activity ?? fallbackActivity(v());
  const lastSeen = () => (props.store.agents().find((a) => a.name === v().name) as { last_seen?: unknown } | undefined)?.last_seen;
  const age = () => ageOf(v(), lastSeen());
  const key = () => (props.index < SHORTCUTS.agentKeys ? shortcutLabel(SHORTCUTS.agent(props.index + 1)) : null);
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={key() ? `${v().name} (${key()})` : v().name}
      selected={props.selected}
      onPress={props.onPress}
      class={`flex-col gap-0.5 px-2 py-1.5 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <View class="h-5 flex-row items-center gap-2">
        <HarnessIcon testID={`${props.testID}-avatar`} harness={v().harness} name={v().name} />
        <Label tone={v().state === "idle" ? "text" : "strong"} medium>{v().name}</Label>
        <Label testID={`${props.testID}-task`} class="flex-1" tone="muted" truncate>{sub()}</Label>
        <StateMark testID={`${props.testID}-status`} state={v().state} />
      </View>
      <View class="h-4 flex-row items-center gap-2 pl-6">
        <Label testID={`${props.testID}-activity`} class="flex-1" size="sm" tone={activityTone(v().state)} truncate>{activity()}</Label>
        <If when={count() > 0}>
          <CountBadge testID={`${props.testID}-count`} n={count()} label={count() === 1 ? "item needs you" : "items need you"} />
        </If>
        <If when={count() === 0 && v().unseen}>
          <View testID={`${props.testID}-unread`} accessibilityLabel="New output" class="h-[7px] w-[7px] rounded-full bg-tone-blue" />
        </If>
        <If when={count() === 0 && !v().unseen && age()}>
          <Label testID={`${props.testID}-age`} size="sm" tone="faint">{age()}</Label>
        </If>
      </View>
    </BaseButton>
  );
}

/** A small leading drawn icon for the nav rows. */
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

/** A nav row: icon, label, then a count (amber pill for the Inbox) or the faint shortcut. */
function NavRow(props: { testID: string; label: string; icon: IconName; selected: boolean; onPress: () => void; hint?: string; count?: number; amber?: boolean }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-8 flex-row items-center gap-2.5 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <NavIcon testID={`${props.testID}-icon`} icon={props.icon} />
      <Label class="flex-1" tone={props.selected ? "strong" : "text"} truncate>{props.label}</Label>
      <If when={props.amber && (props.count ?? 0) > 0}>
        <View testID={`${props.testID}-count`} accessibilityLabel={`${props.count} need you`} class="h-[18px] min-w-[18px] items-center justify-center rounded-full bg-tone-amber px-[5px]">
          <Text class="font-sans text-[11px] leading-[14px] font-bold text-on-tone">{String(props.count)}</Text>
        </View>
      </If>
      <If when={!props.amber && props.count !== undefined}>
        <Label testID={`${props.testID}-count`} size="sm" tone="faint">{String(props.count ?? 0)}</Label>
      </If>
      <If when={props.hint && props.count === undefined}>
        <Label size="sm" tone="faint">{props.hint!}</Label>
      </If>
    </BaseButton>
  );
}

/** A shell row: `$`, "shell 1", then its terminal title (faint, truncated) so two shells in one
 * folder still tell apart by name. */
function ShellRow(props: { testID: string; name: string; subtitle: string | null; selected: boolean; onPress: () => void }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.subtitle ? `${props.name}, ${props.subtitle}` : props.name}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <NavGlyph glyph="$" />
      <Label testID={`${props.testID}-name`} tone={props.selected ? "strong" : "text"}>{props.name}</Label>
      <If when={props.subtitle}>
        <Label testID={`${props.testID}-title`} class="flex-1" size="sm" tone="faint" truncate>{props.subtitle!}</Label>
      </If>
    </BaseButton>
  );
}

export function Sidebar(props: SidebarProps) {
  const store = props.store;
  const shellsOpen = signal(false);
  /** The project switcher's list of machines › projects. */
  const switcherOpen = signal(false);
  /** The add-agent dialog (the Agents "+"). */
  const addDialog = signal<ConfirmSpec | null>(null);
  const canAddAgent = () => store.online() && store.canAct() && store.supports("agent_add");
  const addAgentLabel = () =>
    canAddAgent() ? "Add an agent" : !store.online() ? "Add an agent (not connected)" : !store.canAct() ? "Add an agent (this device is read-only)" : "Add an agent (this host has no agent_add)";
  const addAgentSpec = (): ConfirmSpec => ({
    title: "New agent",
    message: "Starts an agent in the project's team.",
    confirmLabel: "Add agent",
    fields: [
      { id: "harness", label: "Harness", value: "claude", placeholder: "claude, pi, codex" },
      { id: "role", label: "Role", value: "worker", placeholder: "worker or reviewer" },
      { id: "name", label: "Name", placeholder: "optional" },
    ],
    run: async (v) => {
      await store.agentAdd({ harness: v.harness?.trim() || undefined, role: v.role?.trim() || undefined, name: v.name?.trim() || undefined });
    },
  });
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
  const machineRecord = () => store.machines().find((m) => m.name === machine()) ?? null;

  const openMachine = (name: string) => {
    if (store.conn().machine !== name || !store.online()) store.connect(name).catch(() => {});
    props.open({ kind: "machine", name });
  };
  const trimRoot = (r: string) => r.replace(/\/+$/, "");
  /** Whether `p` is the open project: by root when both are known (names repeat across folders). */
  const isOpen = (p: { name: string; path?: string }) => {
    const root = store.projectRoot();
    if (p.path && root && root.startsWith("/")) return trimRoot(p.path) === trimRoot(root);
    return p.name === currentProject();
  };
  /** Opens `p` by its root (a folder), its name only when the root is unknown. */
  const openProject = (m: string, p: { name: string; path?: string }) => {
    if (!isOpen(p)) store.setProject(p.path || p.name).catch(() => {});
    switcherOpen.set(false);
    props.open({ kind: "view", view: "board" });
  };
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
  // The current project's branch for the switcher (not only after Machines or Files read it).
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
    const n = current ? liveAgents(store.agents()).length : projectAgents(store, name);
    const branch = current ? (currentBranch(store) ?? knownBranch(m, name)) : knownBranch(m, name);
    return [branch, String(n)].filter(Boolean).join(" · ");
  };
  /** Projects to list under a machine that is not connected. */
  const offlineProjects = (m: string) => (connected(m) ? [] : (knownSpaces()[m] ?? []));
  /** Agents per project (the open one: its team; others: their team_status read, else agent panes). */
  const agentsOf = (p: { name: string }) => (p.name === currentProject() ? liveAgents(store.agents()).length : projectAgents(store, p.name));
  const groups = () => sortProjects(store.projects(), agentsOf, currentProject());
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
        selected={connected(m) && isOpen(p)}
        onPress={() => openProject(m, p)}
      />,
    );
  const agentItem = (name: string, pane: string | null): NavItem => ({ kind: "agent", name, pane, project: currentProject(), machine: machine() });
  const agents = () => (store.online() || store.conn().machine ? sortAgentViews(store.liveAgentViews()) : []);

  const inbox: NavItem = { kind: "view", view: "inbox" };
  const board: NavItem = { kind: "view", view: "board" };
  const machinesView: NavItem = { kind: "view", view: "machines" };
  const shellItem = (pane: string): NavItem => agentItem(shellName(store, pane), pane);
  /** The open tab is one of the project's shells: its row is highlighted, not "Agents". */
  const shellSelected = () => shellPanes(store).some((p) => sel(shellItem(p.id)));
  const agentSelected = () => (props.selected ?? "").startsWith("agent:") && !shellSelected();
  const openAgents = () => {
    if (props.openAgents) return props.openAgents();
    const first = agents()[0];
    if (first) props.open(agentItem(first.name, first.pane));
  };

  /** The switcher's second line: `machine › path · branch`. */
  const where = () => {
    const m = machine();
    if (!m) return "not connected";
    const full = shortPath(currentProjectRecord(store)?.path ?? null);
    // Middle-truncated, so "· main" stays visible after a long path.
    const path = full ? middleTruncate(full, 26) : null;
    const branch = currentBranch(store) ?? (currentProject() ? knownBranch(m, currentProject()!) : null);
    const tail = [path, branch].filter(Boolean).join(" · ");
    return tail ? `${m} › ${tail}` : m;
  };
  const footerTransport = () => {
    const m = machineRecord();
    const kind = m ? (m.kind ?? m.transport ?? null) : null;
    return transportDetail(kind, store.online() ? store.latencyMs() : null) ?? (m ? transportTag(m) : null);
  };
  const connLabel = () => (machine() ? (store.online() ? "Online" : "Reconnecting") : "Not connected");

  return (
    <View testID={props.testID ?? "sidebar"} class={`flex-col bg-sidebar ${props.class ?? ""}`}>
      {/* Top row: window controls room, ☰ (Linux), search, sidebar toggle. */}
      <View testID="side-top" class="h-11 flex-row items-center gap-1 px-2">
        <If when={props.windowControls}>
          <View class="w-[68px]" />
        </If>
        <If when={props.onMenu}>
          <IconButton testID="side-menu" icon="menu" tone="muted" label="Menu" size="sm" onPress={props.onMenu} />
        </If>
        <View class="flex-1" />
        <IconButton testID="side-search" icon="search" tone="muted" label={`Search (${shortcutLabel(SHORTCUTS.palette())})`} size="sm" onPress={props.shell.openPalette} />
        <If when={props.onToggleSidebar}>
          <IconButton testID="side-toggle" icon="sidebar" tone="muted" label={`Hide sidebar (${shortcutLabel(SHORTCUTS.toggleSidebar())})`} size="sm" onPress={props.onToggleSidebar} />
        </If>
      </View>

      {/* Project switcher. */}
      <View class="px-2 pb-2">
        <BaseButton
          testID="side-switcher"
          accessibilityLabel={`Project ${currentProject() ?? "none"}, switch project`}
          selected={switcherOpen()}
          onPress={() => switcherOpen.set(!switcherOpen())}
          class={`h-12 flex-row items-center gap-2.5 bg-surface px-2 ${V3_RADIUS.row} hover:bg-raised`}
        >
          <LetterAvatar testID="side-switcher-avatar" name={currentProject() ?? machine() ?? "?"} size={28} />
          <View class="flex-1 flex-col">
            <Label testID="side-switcher-project" tone="strong" medium truncate>{currentProject() ?? "No project"}</Label>
            <Label testID="side-switcher-where" size="sm" tone="faint" truncate>{where()}</Label>
          </View>
          <Icon testID="side-switcher-chevrons" name="chevrons-up-down" size={14} tone="faint" />
        </BaseButton>
      </View>

      <Scroll class="flex-1">
        <If when={switcherOpen()}>
          <View testID="side-projects" class="flex-col gap-0.5 border-b border-hairline px-2 pb-2">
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
                      <View
                        testID={`side-machine-${slug(m().name)}-dot`}
                        accessibilityLabel={connected(m().name) ? "Online" : store.conn().machine === m().name ? "Offline" : "Not connected"}
                        class={`h-[7px] w-[7px] rounded-full ${connected(m().name) ? "bg-tone-green" : store.conn().machine === m().name ? "bg-tone-amber" : "bg-faint"}`}
                      />
                      <Label size="sm" tone="muted" medium truncate>{m().name}</Label>
                      <If when={transportTag(m())}>
                        <Label testID={`side-machine-${slug(m().name)}-tag`} size="sm" tone="faint">{transportTag(m())!}</Label>
                      </If>
                      <If when={m().mode === "read-only"}>
                        <Label testID={`side-machine-${slug(m().name)}-mode`} size="sm" tone="faint">read-only</Label>
                      </If>
                    </BaseButton>,
                  )}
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
                    {/* Not connected: the projects seen there before, with no live counts, folded. */}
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
                                      switcherOpen.set(false);
                                      props.open(board);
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
                </View>
              )}
            </Each>
            <SidebarRow testID="side-pair" label="Pair a machine…" leading={<NavIcon icon="plus" />} onPress={() => props.open(machinesView)} />
            <If when={props.onConnectAnother}>
              <SidebarRow
                testID="side-connect-another"
                label="Connect another machine…"
                leading={<NavIcon icon="home" />}
                onPress={() => {
                  switcherOpen.set(false);
                  props.onConnectAnother?.();
                }}
              />
            </If>
          </View>
        </If>

        <View testID="side-nav" class="flex-col gap-0.5 px-2 py-2">
          <NavRow testID="side-board" label="Board" icon="kanban" hint={shortcutLabel(SHORTCUTS.board())} selected={sel(board)} onPress={() => props.open(board)} />
          <NavRow testID="side-agents" label="Agents" icon="grid" count={agents().length} hint={shortcutLabel(SHORTCUTS.agents())} selected={agentSelected()} onPress={openAgents} />
          <NavRow testID="side-inbox" label="Inbox" icon="tray" amber count={store.attentionCount()} hint={shortcutLabel(SHORTCUTS.inbox())} selected={sel(inbox)} onPress={() => props.open(inbox)} />
        </View>

        {/* Before the project's first team_status: quiet placeholder rows, not an empty team. */}
        <If when={store.online() && !store.statusLoaded() && agents().length === 0}>
          <View testID="side-agents-loading" accessibilityLabel="Loading agents" class="flex-col gap-1.5 px-4 pb-2">
            <View class="h-7 flex-row items-center">
              <Label class="flex-1" size="sm" tone="muted" medium>Agents</Label>
            </View>
            <View class="h-5 w-40 rounded-[4px] bg-raised" />
            <View class="h-5 w-32 rounded-[4px] bg-raised opacity-60" />
          </View>
        </If>
        <If when={agents().length > 0 || shellPanes(store).length > 0 || (store.online() && store.statusLoaded())}>
          <View testID="side-agent-list" class={`flex-col ${store.online() ? "" : "opacity-60"}`}>
            <View class="h-7 flex-row items-center pl-4 pr-2">
              <Label class="flex-1" size="sm" tone="muted" medium>Agents</Label>
              <If when={store.mode() !== "read-only"}>
                <IconButton testID="side-add-agent" icon="plus" tone="muted" size="sm" label={addAgentLabel()} disabled={!canAddAgent()} onPress={() => addDialog.set(addAgentSpec())} />
              </If>
            </View>
            <View class="flex-col gap-0.5 px-2 pb-2">
              <Each of={agents()} key={(a) => a.name}>
                {(a, i) =>
                  ctx(
                    `agent-${slug(a().name)}`,
                    agentItem(a().name, a().pane),
                    <SideAgentRow
                      store={store}
                      testID={`side-agent-${slug(a().name)}`}
                      view={a()}
                      index={i()}
                      selected={sel(agentItem(a().name, a().pane))}
                      onPress={() => props.open(agentItem(a().name, a().pane))}
                    />,
                  )
                }
              </Each>
              <If when={shellPanes(store).length > 0 || canNewShell(store)}>
                <View class="flex-row items-center">
                  <View class="flex-1">
                    <SidebarRow
                      testID="side-shells"
                      label={`Shells (${shellPanes(store).length})`}
                      leading={<NavIcon icon={shellsOpen() ? "chevron-down" : "chevron"} />}
                      onPress={() => shellsOpen.set(!shellsOpen())}
                    />
                  </View>
                  <If when={canNewShell(store)}>
                    <IconButton
                      testID="side-new-shell"
                      icon="plus"
                      tone="muted"
                      size="sm"
                      label={newShellLabel(store)}
                      onPress={() => void openNewShell({ store, shell: { ...props.shell, open: (item, mode) => props.open(item, mode) } })}
                    />
                  </If>
                </View>
                <If when={shellsOpen()}>
                  <Each of={shellPanes(store)} key={(p) => p.id}>
                    {(s) =>
                      ctx(
                        `shell-${slug(s().id)}`,
                        shellItem(s().id),
                        <ShellRow
                          testID={`side-shell-${slug(s().id)}`}
                          name={shellName(store, s().id)}
                          subtitle={shellSubtitle(s())}
                          selected={sel(shellItem(s().id))}
                          onPress={() => props.open(shellItem(s().id))}
                        />,
                      )
                    }
                  </Each>
                </If>
              </If>
            </View>
          </View>
        </If>
      </Scroll>

      <ConfirmDialog testID="side-add-agent-dialog" spec={addDialog()} onClose={() => addDialog.set(null)} />

      {/* Footer: connection, transport · latency (the last host_info round trip), settings. */}
      <View testID="side-footer" class="h-10 flex-row items-center gap-2 border-t border-hairline px-2">
        {/* The connection line opens Machines too (BB-09), like the gear. */}
        <BaseButton
          testID="side-footer-machines"
          accessibilityLabel={`${machine() ?? "Not connected"}: machines and settings`}
          onPress={() => props.open(machinesView)}
          class={`h-8 min-w-0 flex-1 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} hover:bg-raised`}
        >
          <View
            testID="side-conn-dot"
            accessibilityLabel={connLabel()}
            class={`h-[7px] w-[7px] rounded-full ${machine() ? (store.online() ? "bg-tone-green" : "bg-tone-amber") : "bg-faint"}`}
          />
          <Label testID="side-conn-machine" tone="text" truncate>{machine() ?? "Not connected"}</Label>
          <If when={footerTransport()}>
            <Label testID="side-conn-transport" size="sm" tone="faint" truncate>{footerTransport()!}</Label>
          </If>
          <If when={machine() && !store.online()}>
            <Pill testID="side-conn-offline" label="reconnecting" tone="amber" />
          </If>
        </BaseButton>
        <IconButton testID="side-settings" icon="gear" tone="muted" label="Machines and settings" size="sm" selected={sel(machinesView)} onPress={() => props.open(machinesView)} />
      </View>
    </View>
  );
}

// The client store: reactive state (NSH signals) over a Backend, kept
// current by an event loop (events_wait long-poll), plus a pane content
// poller and the app-side unread set (screens.md 1.2 fallback for G4).
//
// Rules (AGENTS.md, screens.md section 0):
// - Snapshots on connect and on `reset: true`.
// - Ledger events with data.delta (0.48) patch the board (tasks, leases,
//   agents) and the approval list; without one, re-fetch team_status (debounced),
//   and a delta-less task.* event first moves its card from its kind and agent.
// - candi events re-fetch their own slice (workspaces / tabs / panes).
// - `pane.agent_status_changed` patches the pane in place and may mark it unread.
// - Host confirms: seeded from `pending_confirms` with every snapshot (the event
//   cursor starts at "now"), then host.confirm_pending / _resolved keep them current.

import { batch, computed, signal, Storage } from "nsh";
import type { Backend } from "./backend";
import { createAgentModel, type AgentModelOptions, type LeaseRequest } from "./agentModel";
import { applyDelta, applyTaskEvent, deltaOf } from "./delta";
import { handled } from "./promise";
import { findProject, isProjectAmbiguous, liveAgents, nextShellName, projectOfPane, qualifyPane, type ProjectTeam } from "./scope";
import type {
  AgentAddInput,
  AgentFeatures,
  AgentPromptOptions,
  AgentSummary,
  HarnessInfo,
  HostLeaseRequest,
  Board,
  BoardPlacement,
  ConnState,
  FilesListOptions,
  GitDiffOptions,
  GitStatus,
  Grant,
  GrepOptions,
  HostConfirm,
  HostInfo,
  LayoutInfo,
  LayoutNode,
  PairHandle,
  PairRequest,
  PairStep,
  PaneReadOptions,
  PaneStreamEvent,
  PendingConfirm,
  ProgramStatus,
  ReviewQueue,
  JgEvent,
  LayoutPreset,
  Machine,
  Pane,
  PaneProcess,
  Project,
  SavedSshMachine,
  MachineInstall,
  SessionList,
  Tab,
  TaskAddInput,
  TaskDetail,
  TaskLedger,
  TaskSummary,
  Workspace,
  ZoomMode,
} from "./types";

/** Timings, overridable for tests. */
export interface StoreOptions {
  /** Debounce of team_status re-fetches after ledger events (ms). */
  teamDebounceMs?: number;
  /** Pane poller tick (ms): visible panes are read every tick, others every `hiddenEvery` ticks. */
  paneTickMs?: number;
  /** BB-11: how often host_info is timed again for the sidebar footer's latency while online (ms). */
  latencyPingMs?: number;
  hiddenEvery?: number;
  /** events_wait timeout (s). */
  eventTimeoutSec?: number;
  /** Wait before polling events again after an error (ms). */
  eventRetryMs?: number;
  /** Lines of scrollback read per watched pane (the Conversation parses them). */
  paneLines?: number;
  /** Most recent event batches kept for `onEvents` replay (oldest dropped). */
  eventBuffer?: number;
  /** Shortest gap between two reads of every project's team (refreshProjectTeams, ms). */
  projectTeamsMinMs?: number;
  /** Trailing debounce of pane_list re-reads after pane/process events (ms). */
  paneRefreshMs?: number;
  /** After moving to the open project's session, when to re-read projects if no reconnect was seen (ms). */
  switchCheckMs?: number;
  /** The open project's team_status failures in a row before the stale banner shows. */
  staleAfterFailures?: number;
  /** Or: how long (ms) the open project's team_status has kept failing before it shows. */
  staleAfterMs?: number;
  /** While the open project's team_status fails, when to read it again (ms). */
  staleRetryMs?: number;
  /** The v4 agent model's timings, parsers and notification hooks. */
  model?: AgentModelOptions;
  /** Storage key that keeps past agents' names across launches (null: memory only, as in tests). */
  agentNamesKey?: string | null;
}

const DEFAULTS: Required<StoreOptions> = {
  teamDebounceMs: 50, // delta-less task.* events patch the card first (latency-052), so this only batches
  paneTickMs: 250, // 4 Hz for visible panes
  latencyPingMs: 15_000,
  hiddenEvery: 4, // 1 Hz otherwise
  eventTimeoutSec: 25,
  eventRetryMs: 2000,
  paneLines: 400,
  eventBuffer: 200,
  projectTeamsMinMs: 10000,
  paneRefreshMs: 500,
  switchCheckMs: 1500,
  staleAfterFailures: 3,
  staleAfterMs: 15000,
  staleRetryMs: 5000,
  model: {},
  agentNamesKey: null,
};

/** `{id, name}` pairs an event names: its data.delta.agent, or `agent.added`'s id + data.name. */
export function agentNamesIn(e: unknown): [string, string][] {
  const o = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
  const ev = o(e);
  if (!ev) return [];
  const data = o(ev.data);
  const out: [string, string][] = [];
  const a = o(ev.delta)?.agent ?? o(data?.delta)?.agent;
  const d = o(a);
  if (d && typeof d.id === "string" && typeof d.name === "string") out.push([d.id, d.name]);
  const id = typeof ev.agent === "string" ? ev.agent : null;
  if (id && /^a\d+$/.test(id) && typeof data?.name === "string") out.push([id, data.name]);
  return out;
}

/** An agent id as jonggrang makes them (`a31`): what a task keeps as its assignee once the agent is forgotten. */
export const isAgentId = (s: string) => /^a\d+$/.test(s);

/** Called with each batch of events the loop receives (never empty, never a reset)
 * and when it was received (epoch ms; for a replayed batch, the original time). */
export type StoreEventListener = (events: JgEvent[], receivedAt: number) => void;

/** One buffered batch. */
export interface ReceivedBatch {
  /** Epoch ms the loop received it. */
  at: number;
  events: JgEvent[];
}

export interface OnEventsOptions {
  /** Also call `fn` now with every batch still in the ring buffer, oldest first. Default true. */
  replay?: boolean;
}

/** Event kinds the store follows. */
export const EVENT_KINDS = ["task", "review", "agent", "lease", "workspace", "tab", "pane", "layout", "host", "ci", "notify"];

/** True for a host before 0.48 refusing a 0.48 tool (hide the feature, do not show the error). */
export const isUnsupported = (e: unknown) => message(e).startsWith("unsupported:");

/** The error of a call cut off because this app closed its own connection (a reconnect, a
 * session switch, quitting): jg-bridge's stdio transport says "closed by this client". */
export const isSelfClosed = (e: unknown) => message(e).includes("closed by this client");

/** Errors that mean the connection itself went away (the SDK's Closed, Unreachable, HostStopped
 * and ModeChanged texts) or is not up (the native core's "offline: …", "not online (…)", "not
 * connected"), not one call failing: the connection banner shows these. */
export const isConnectionLost = (e: unknown) =>
  /^(connection closed|host unreachable|the host's tunnel daemon stopped|mode changed by the host|offline: |not online \(|not connected$)/.test(message(e));

/** Agent statuses that mark a pane unread when it is not visible. */
export const UNREAD_STATUSES = ["done", "error", "blocked"];

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A confirm from `pending_confirms` or the data of a host.confirm_pending event. */
export function hostConfirmOf(raw: Partial<PendingConfirm> | Record<string, unknown>, receivedAt = Date.now()): HostConfirm | null {
  const r = raw as Record<string, unknown>;
  const id = str(r.id);
  if (!id) return null;
  const at = num(r.at_ms) ?? receivedAt;
  const secs = num(r.secs);
  return { id, tool: str(r.tool) ?? "action", why: str(r.why), pane: str(r.pane), client: str(r.client), until: secs !== null ? at + secs * 1000 : null };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Whether `ref` is a root path (not a project name). */
/**
 * Whether `e` is the host refusing an action for want of the user's candi confirm (control
 * mode: `confirm_nobody` / `confirm_timeout` / `confirm_denied`), matched on the code or, when
 * the code is lost, on the host's words.
 */
export function isConfirmRefusal(e: unknown): boolean {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  return /^\[?confirm_(nobody|timeout|denied)\b/.test(raw.trim()) || /nobody attached to confirm|waiting for the user's confirm|denied by the user/i.test(raw);
}

const isPath = (ref: string) => ref.startsWith("/") || ref.startsWith("~") || /^[A-Za-z]:[\\/]/.test(ref);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Store = ReturnType<typeof createStore>;

/** A store over `backend`. Call `start()` once; screens read its signals. */
export function createStore(backend: Backend, options: StoreOptions = {}) {
  const opt = { ...DEFAULTS, ...options };

  // --- state ---
  const conn = signal<ConnState>({ state: "idle", machine: null, project: null });
  const machines = signal<Machine[]>([]);
  /** jonggrang's saved ssh machines on this computer (suggestions for the SSH form). */
  const sshSuggestions = signal<SavedSshMachine[]>([]);
  /** Whether this build can reach hosts over ssh / locally: null until known, false on mobile. */
  const stdioSupported = signal<boolean | null>(null);
  /** Whether a local jonggrang was found ("This computer"). */
  const localAvailable = signal(false);
  const projects = signal<Project[]>([]);
  const session = signal<string | null>(null);
  const currentProject = signal<string | null>(null);
  /** The open project's root when it was picked by path (names repeat across folders). */
  const currentRoot = signal<string | null>(null);
  /** The candi session the connection is moving to (the open project runs there), else null.
   * While set, pane / workspace / tab snapshots are dropped: they would be the old session's. */
  const switching = signal<string | null>(null);
  const sessions = signal<SessionList | null>(null);
  const board = signal<Board | null>(null);
  const reviews = signal<TaskSummary[]>([]);
  const taskDetail = signal<TaskDetail | null>(null);
  const workspaces = signal<Workspace[]>([]);
  const tabs = signal<Tab[]>([]);
  const panes = signal<Pane[]>([]);
  const paneText = signal<Record<string, string>>({});
  const unread = signal<string[]>([]);
  const visiblePanes = signal<string[]>([]);
  const pending = signal<string[]>([]);
  const lastError = signal<string | null>(null);
  /** Runs the action behind lastError again (set by act; null for other errors). */
  const lastRetry = signal<(() => Promise<unknown>) | null>(null);
  /** The last failure of background work (polling, snapshots, reads the user did not ask for):
   * a quiet status the Machines page shows, never a toast. */
  const backgroundError = signal<BackgroundError | null>(null);
  /** The open project's team_status failing in a row (null after a success): feeds `refreshStale`. */
  const teamFailure = signal<TeamFailure | null>(null);
  const loading = signal(false);
  // 0.48
  /** Tools the host lists for this device (empty until online, or on a host that cannot say). */
  const tools = signal<string[]>([]);
  const grant = signal<Grant | null>(null);
  const hostInfo = signal<HostInfo | null>(null);
  /** How long the last host_info took (ms): the sidebar footer's latency; null until measured. */
  const latencyMs = signal<number | null>(null);
  /** 0.50: which agent tools the host offers, read once per connection (null until known). */
  const agentFeatures = signal<AgentFeatures | null>(null);
  /** 0.50: harness_status (installed, version, logged in); null on an older host or until read. */
  const harnesses = signal<HarnessInfo[] | null>(null);
  /** Split trees by tab id, loaded with `loadLayout` (kept current by layout events). */
  const layouts = signal<Record<string, LayoutInfo>>({});
  const reviewQueue = signal<ReviewQueue | null>(null);
  const gitStatus = signal<GitStatus | null>(null);
  /** Actions waiting for the user's confirm on the host, oldest first (seeded, then live). */
  const confirms = signal<HostConfirm[]>([]);
  /** Claim time, finish time and commit per task id (task_ledger once per project, then live
   * task.claimed / task.done / task.approval events). Empty on a host without events_history. */
  const taskLedger = signal<Record<string, TaskLedger>>({});
  /** Files each task touched (`diff {task}`), read on demand by `loadTaskFiles`. */
  const taskFiles = signal<Record<string, number>>({});
  /** 0.52: the host's open lease requests (`lease_requests`); null on an older host or until read. */
  const hostLeaseRequests = signal<LeaseRequest[] | null>(null);
  /** The project whose task_ledger was read (null: none yet on this connection). */
  let ledgerFor: string | null = null;
  /** A snapshot is due: read task_ledger again (events may have been missed). */
  let ledgerStale = true;
  /** Each running project's team (team_status {project}) by project name, for counts before it is opened. */
  const projectTeams = signal<Record<string, ProjectTeam>>({});
  /** Projects ("" = the unscoped one) whose team_status has answered since connect: until then the
   * board is loading, not empty. */
  const loadedStatus = signal<Record<string, true>>({});
  /** Every agent name seen, by project and agent id: a forgotten agent's tasks keep only its id. */
  const agentNames = signal<Record<string, Record<string, string>>>({});

  // --- derived ---
  const online = computed(() => conn().state === "online");
  const mode = computed(() => conn().mode ?? null);
  /** False in read-only mode: screens hide every action. */
  const canAct = computed(() => online() && mode() !== "read-only");
  const agents = computed(() => board()?.agents ?? []);
  const tasks = computed(() => board()?.tasks ?? []);
  /** Panes the host marks unseen (0.48), plus the app-side unread set. */
  const unseenPanes = computed(() => {
    const set = new Set(unread());
    return panes().filter((p) => p.unseen || set.has(p.id)).map((p) => p.id);
  });
  const focusedWorkspace = computed(() => workspaces().find((w) => w.focused) ?? null);
  const unreadByWorkspace = computed(() => {
    const out: Record<string, number> = {};
    const set = new Set(unread());
    for (const p of panes()) if (set.has(p.id) && p.workspace) out[p.workspace] = (out[p.workspace] ?? 0) + 1;
    return out;
  });

  // --- internals ---
  let running = false;
  let gen = 0; // bumps when the connection goes away: stale loops stop
  let teamTimer: number | undefined;
  let queueTimer: number | undefined;
  let paneTimer: number | undefined;
  let latencyTimer: number | undefined;
  let paneListTimer: number | undefined;
  let tick = 0;
  const watched = new Map<string, number>(); // pane → watchers
  const reading = new Set<string>();
  const listeners = new Set<StoreEventListener>();
  let afterSnapshot: () => void = () => undefined; // set once the agent model exists
  let recent: ReceivedBatch[] = []; // ring buffer of the last `eventBuffer` batches
  // Confirm ids seen live while a seed is in flight: the seed is older than them.
  let seeding = 0;
  const liveAdded = new Set<string>();
  const liveResolved = new Set<string>();

  /** An error for the toast. `user`: from an action the user started (act). A lost connection is
   * the reconnect banner's to show, never a toast from background work (a transcript or queue read
   * in flight when the operator child ends), and one this app closed itself ("closed by this
   * client": a reconnect, a session switch) never toasts at all. */
  function fail(e: unknown, user = false): void {
    // project_ambiguous is the host asking which project: the app scopes the next call, the user has
    // nothing to act on (first run, a repeated name). Never a toast.
    if (isProjectAmbiguous(e)) return background(e);
    if (isSelfClosed(e) || (!user && isConnectionLost(e))) return background(e);
    batch(() => {
      lastRetry.set(null);
      lastError.set(message(e));
    });
  }

  /** A failure of background work: the quiet status (Machines page), not a toast. `unsupported:`
   * (an older host) is dropped. The same text again bumps the count and time. */
  function background(e: unknown): void {
    if (isUnsupported(e)) return;
    const text = message(e);
    const prev = backgroundError();
    backgroundError.set({ text, at: Date.now(), count: prev && prev.text === text ? prev.count + 1 : 1 });
  }

  async function refreshMachines(): Promise<void> {
    try {
      machines.set(await backend.machines());
    } catch (e) {
      background(e);
    }
  }

  /** Loads the ssh suggestions; an `unsupported:` rejection marks ssh/local as unavailable here. */
  async function loadSshSuggestions(): Promise<void> {
    try {
      const list = await backend.savedSshMachines();
      batch(() => {
        sshSuggestions.set(list.filter((m) => m.target && m.target.trim() !== ""));
        stdioSupported.set(true);
        localAvailable.set(backend.localAvailable());
      });
    } catch (e) {
      if (isUnsupported(e)) {
        batch(() => {
          stdioSupported.set(false);
          localAvailable.set(false);
          sshSuggestions.set([]);
        });
      } else {
        stdioSupported.set(true);
      }
    }
  }

  async function refreshProjects(): Promise<void> {
    const p = await backend.projects();
    batch(() => {
      projects.set(p.projects);
      session.set(p.session ?? null);
      // A root given before the list was known now has its name.
      const cur = currentProject();
      if (cur && isPath(cur)) pick(cur);
    });
    const to = switching();
    if (to !== null && session() === to) {
      // The connection now serves the project's session: load its panes.
      switching.set(null);
      tried.clear();
      await Promise.allSettled([refreshWorkspaces(), refreshTabs(), refreshPanes()]);
    }
    checkStaleSession();
    followProjectSession();
    // A name given before the list was known (relaunch, connect) now resolves to its root.
    const want = scopeOf(currentProject());
    if (want !== sentScope) {
      scope(currentProject());
      if (online() && ledgerScopeReady()) {
        ledgerStale = false;
        void refreshTaskLedger(projectKey(currentProject()));
      }
      // Only a repeated name was refused (project_ambiguous): read that board again now.
      const repeated = projects().filter((x) => x.name === currentProject()).length > 1;
      if (repeated && online()) await refreshTeam().catch(background);
    }
  }

  /**
   * What the host is told for `ref` (a project name or root): the project's root path. Names repeat
   * across folders (two `jg-uji` checkouts), and the host refuses an ambiguous name with
   * project_ambiguous on every project-scoped call: agent_prompt never arrived. A repeated name goes
   * to its running, most recently used project; an unknown name is passed as it is.
   */
  function scopeOf(ref: string | null | undefined): string | null {
    if (!ref) return null;
    if (isPath(ref)) return ref;
    const root = currentRoot();
    if (root && ref === currentProject()) return root;
    const same = projects().filter((p) => p.name === ref && p.path);
    if (same.length === 0) return ref;
    const recent = (a: Project, b: Project) => Number(b.running) - Number(a.running) || (b.last_used ?? 0) - (a.last_used ?? 0);
    return [...same].sort(recent)[0].path;
  }
  /**
   * Opens `ref` in the UI: a root path keeps that root (the project's name is shown), a name goes
   * through scopeOf. A path the list does not know yet stays the name until the list arrives.
   */
  function pick(ref: string | null | undefined): void {
    if (!ref) {
      batch(() => {
        currentProject.set(null);
        currentRoot.set(null);
      });
      return;
    }
    if (!isPath(ref)) {
      batch(() => {
        currentRoot.set(null);
        currentProject.set(ref);
      });
      return;
    }
    const p = findProject(projects(), ref);
    batch(() => {
      currentRoot.set(p?.path ?? ref);
      currentProject.set(p?.name ?? ref);
    });
  }

  // --- the open project's candi session ---
  // pane_list lists only the operator's session, and pane ids repeat across sessions: a project
  // whose team runs in another session has no panes here. An ssh/local connection follows it there
  // (followMachineSession reconnects with --session S for this connection only: the saved machine
  // keeps its session; only the Machine page's explicit choice saves one); iroh/lite cannot, and
  // the UI says so. A 0.51 host reaches every session and is not moved, unless the connection's
  // own session is stopped (a stale saved one): then it follows the project's too.

  /** Sessions already tried for this connection (a host that stays put is not asked again). */
  const tried = new Set<string>();
  /** The connection's own session when session_list says it is stopped (checked once per session
   * per connection, on a 0.51 host whose open project runs elsewhere). */
  const stoppedOwn = signal<string | null>(null);
  const staleChecked = new Set<string>();
  let switchTimer: number | undefined;

  /** The open project, as the host's list has it. */
  const openProject = computed(() => findProject(projects(), currentRoot() ?? scopeOf(currentProject())));
  /** 0.51: one connection reaches the panes of every candi session in scope (pane_list
   * {all_sessions}; panes keyed by their qualified id). Session-follow is then never needed. */
  const paneSessions = computed(() => !!agentFeatures()?.pane_sessions || panes().some((p) => !!p.qualified_id));
  /** A bare pane id of the connection's own session (events, confirms) as the store keys it. */
  const qid = (id: string): string => (paneSessions() ? qualifyPane(id, session()) : id);
  /** The session the open project runs in when it is not the connection's and the connection
   * cannot reach its panes (a host before 0.51), else null. */
  const projectSession = computed(() => {
    const want = openProject()?.session;
    const have = session();
    if (!want || !have || want === have) return null;
    // Until the host's features are read it may be a 0.51 one, which is never moved.
    if (agentFeatures() === null && !paneSessions()) return null;
    return !paneSessions() || stoppedOwn() === have ? want : null;
  });

  /** 0.51: asks session_list once whether the connection's own session still runs when the open
   * project runs in another one. A stopped own session (a stale saved one) is not served: the
   * connection then follows the project's session like a 0.50 one. */
  function checkStaleSession(): void {
    const have = session();
    const want = openProject()?.session;
    if (!paneSessions() || !have || !want || want === have || staleChecked.has(have) || !online()) return;
    staleChecked.add(have);
    void backend
      .sessions()
      .then((list) => {
        const own = list.sessions.find((x) => x.name === have);
        if (own && !own.running && session() === have) {
          stoppedOwn.set(have);
          followProjectSession();
        }
      })
      .catch(background);
  }
  /** The connected machine's saved entry. */
  const connMachine = computed(() => machines().find((m) => m.name === conn().machine) ?? null);
  /** Whether this connection can move to another candi session (ssh/local, in a build that can). */
  const canFollowSession = computed(() => {
    const m = connMachine();
    const kind = m?.kind ?? m?.transport;
    return !!m && (kind === "ssh" || kind === "local") && backend.canSetSession();
  });

  function clearSessionSlices(): void {
    batch(() => {
      // The board is the project's, but the old one's until the reconnect reads it: loading.
      board.set(null);
      reviews.set([]);
      loadedStatus.set({});
      workspaces.set([]);
      tabs.set([]);
      panes.set([]);
      paneText.set({});
      unread.set([]);
      layouts.set({});
    });
  }

  /** Moves the connection to the open project's session when it runs in another one and the
   * connection can follow (once per session per connection). */
  function followProjectSession(): void {
    const to = projectSession();
    if (!to || !online() || switching() === to || tried.has(to) || !canFollowSession()) return;
    // Automatic: a stale session ("candi is not running …") is a quiet status, not a toast.
    void switchSession(to, background).catch(() => undefined);
  }

  async function switchSession(to: string, report: (e: unknown) => void = fail): Promise<void> {
    const machine = conn().machine;
    if (!machine) throw new Error("not connected");
    tried.add(to);
    switching.set(to);
    clearSessionSlices();
    try {
      // Transient: never written into the saved machine.
      await backend.followMachineSession(machine, to);
    } catch (e) {
      switching.set(null);
      report(e);
      throw e;
    }
    void refreshMachines();
    // The reconnect re-fetches everything when it goes online; one that never looked offline
    // (a fast reconnect) is caught here.
    if (switchTimer !== undefined) clearTimeout(switchTimer);
    switchTimer = setTimeout(() => {
      switchTimer = undefined;
      if (switching() === to && online()) void refreshProjects().catch(background);
    }, opt.switchCheckMs);
  }

  /** A new connection opening `project`: nothing loaded, no session tried yet. */
  function openFresh(project: string | null | undefined): void {
    tried.clear();
    staleChecked.clear();
    stoppedOwn.set(null);
    switching.set(null);
    pick(project ?? null);
    loadedStatus.set({});
    sentScope = scopeOf(currentRoot() ?? project);
  }

  /** The scope last handed to the backend (connect / setProject). */
  let sentScope: string | null = null;
  function scope(ref: string | null | undefined): string | null {
    sentScope = scopeOf(ref);
    backend.setProject(sentScope);
    return sentScope;
  }

  const projectKey = (p: string | null | undefined) => p ?? "";
  /** Whether the scope the host holds can serve events_history: a root, no project, or a name the
   * (loaded) project list does not know. */
  const ledgerScopeReady = (): boolean => !sentScope || isPath(sentScope) || (projects().length > 0 && !projects().some((p) => p.name === sentScope));

  function markLoaded(project: string): void {
    if (!loadedStatus()[project]) loadedStatus.set({ ...loadedStatus(), [project]: true });
  }

  /** Records `{id → name}` pairs for `project`; saved when `agentNamesKey` is set. */
  function learnNames(project: string, pairs: Iterable<[string, string]>): void {
    const cur = agentNames()[project] ?? {};
    let next: Record<string, string> | null = null;
    for (const [id, name] of pairs) {
      if (!id || !name || name === id || (next ?? cur)[id] === name) continue;
      next = { ...(next ?? cur), [id]: name };
    }
    if (!next) return;
    agentNames.set({ ...agentNames(), [project]: next });
    if (opt.agentNamesKey) Storage.setItem(opt.agentNamesKey, JSON.stringify(agentNames())).catch(() => undefined);
  }

  function learnFromBoard(project: string, b: Board): void {
    const pairs: [string, string][] = b.agents.map((a) => [a.id, a.name]);
    if (Array.isArray(b.events)) for (const e of b.events) pairs.push(...agentNamesIn(e));
    learnNames(project, pairs);
  }

  if (opt.agentNamesKey) {
    Storage.getItem(opt.agentNamesKey).then(
      (raw) => {
        if (!raw) return;
        try {
          const saved = JSON.parse(raw) as Record<string, Record<string, string>>;
          for (const [p, names] of Object.entries(saved ?? {})) if (names && typeof names === "object") learnNames(p, Object.entries(names));
        } catch {
          // A bad entry is dropped: names come back from the next team_status.
        }
      },
      () => undefined,
    );
  }

  async function refreshTeam(): Promise<void> {
    const project = projectKey(currentProject());
    let b: Board;
    let r: TaskSummary[];
    try {
      [b, r] = await Promise.all([backend.teamStatus(), backend.reviews()]);
    } catch (e) {
      // No project open on a host with several: there is no board yet, which is not an error.
      if (!isProjectAmbiguous(e)) {
        teamFailed(project, e);
        throw e;
      }
      batch(() => {
        board.set(null);
        reviews.set([]);
        markLoaded(project);
        teamRefreshed();
      });
      return;
    }
    batch(() => {
      board.set(b);
      reviews.set(r);
      markLoaded(project);
      learnFromBoard(project, b);
      teamRefreshed();
    });
    // events_history takes the project's root: a name still unresolved (connect before the
    // project list) fails on a real host ("candi is not running"). refreshProjects reads it then.
    if ((ledgerFor !== project || ledgerStale) && ledgerScopeReady()) {
      ledgerStale = false;
      void refreshTaskLedger(project);
    }
    if (supports("review_list")) backend.reviewList().then((q) => reviewQueue.set(q), quiet);
    if (supports("lease_requests")) void refreshLeaseRequests();
    const open = taskDetail();
    if (open) taskDetail.set(await backend.task(open.id));
  }

  let staleTimer: number | undefined;
  let staleRetry: number | undefined;
  /** The open project's team_status failed: count it, and read it again in a while (the board
   * would stay stale until the next event otherwise). Background projects never come here. */
  function teamFailed(project: string, e: unknown): void {
    if (isUnsupported(e) || project !== projectKey(currentProject())) return;
    const now = Date.now();
    const prev = teamFailure();
    const same = prev !== null && prev.project === project;
    const since = same ? prev.since : now;
    const count = same ? prev.count + 1 : 1;
    const shown = count >= opt.staleAfterFailures || now - since >= opt.staleAfterMs;
    teamFailure.set({ project, text: message(e), since, count, shown });
    if (!shown && staleTimer === undefined) {
      staleTimer = setTimeout(() => {
        staleTimer = undefined;
        const f = teamFailure();
        if (f && f.project === project && f.since === since && !f.shown) teamFailure.set({ ...f, shown: true });
      }, opt.staleAfterMs - (now - since));
    }
    if (staleRetry === undefined && online()) {
      staleRetry = setTimeout(() => {
        staleRetry = undefined;
        const f = teamFailure();
        if (f && f.project === projectKey(currentProject()) && online()) refreshTeam().catch(background);
      }, opt.staleRetryMs);
    }
  }
  function teamRefreshed(): void {
    if (teamFailure() !== null) teamFailure.set(null);
    clearTimeout(staleTimer);
    clearTimeout(staleRetry);
    staleTimer = undefined;
    staleRetry = undefined;
  }
  /** What the stale banner shows: the open project's refresh keeps failing (online only: offline
   * has the reconnect banner). */
  const refreshStale = computed((): RefreshStale | null => {
    const f = teamFailure();
    if (!f || !f.shown || !online() || f.project !== projectKey(currentProject())) return null;
    return { project: currentProject() ?? "", reason: shortReason(f.text), since: f.since, count: f.count };
  });

  /** Whether the host lists `tool` (assume yes before the list arrives or when it cannot say). */
  function supports(tool: string): boolean {
    const t = tools();
    return t.length === 0 || t.includes(tool);
  }

  /** The host refused mark_seen once (its candi lacks it); the unseen flag stays app-side. */
  let markSeenRefused = false;

  /** Ignores `unsupported:` (an older host); reports anything else. */
  function quiet(e: unknown): void {
    background(e);
  }

  async function refreshHost(): Promise<void> {
    grant.set(backend.grant());
    try {
      tools.set(await backend.toolNames());
    } catch (e) {
      quiet(e);
    }
    pingLatency(true);
    await Promise.all([refreshConfirms(), refreshFeatures()]);
  }

  /** 0.53: shells this connection opened (pane_open_shell): typing, resize and close need no
   * candi confirm. Cleared with the connection (the host forgets them too). */
  const ownedPanes = signal<string[]>([]);
  /** 0.53: typing goes to the pane raw (pane_write) instead of parsed into pane_send / pane_keys. */
  const canWrite = computed(() => !!agentFeatures()?.shell && supports("pane_write"));

  let pinging = false;
  /** BB-11: times one host_info round trip for the sidebar footer (at connect, then every
   * latencyPingMs while online), so the number follows the live connection instead of the value
   * measured at connect. One ping at a time; a ping that outlives its connection is dropped. */
  function pingLatency(connecting = false): void {
    if (pinging || (!connecting && !online())) return;
    const g = gen;
    // 0.53: the cheap `ping` tool (the core times it); before, a timed host_info.
    if (agentFeatures()?.ping) {
      pinging = true;
      backend.ping().then(
        (r) => {
          pinging = false;
          if (g === gen && typeof r.rtt_ms === "number") latencyMs.set(r.rtt_ms);
        },
        (e) => {
          pinging = false;
          quiet(e);
        },
      );
      return;
    }
    if (!supports("host_info")) return;
    pinging = true;
    const t0 = Date.now();
    backend.hostInfo().then(
      (h) => {
        pinging = false;
        if (g !== gen) return;
        batch(() => {
          hostInfo.set(h);
          latencyMs.set(Date.now() - t0);
        });
      },
      (e) => {
        pinging = false;
        quiet(e);
      },
    );
  }

  let featuresGen = -1;
  /** Reads the 0.50 features once per connection (all false when the core cannot say), then
   * harness_status when the host has it. */
  async function refreshFeatures(): Promise<void> {
    if (featuresGen !== gen) {
      const myGen = gen;
      let f: AgentFeatures;
      try {
        f = await backend.agentFeatures();
      } catch {
        f = { transcript: false, agent_state: false, prompt_queue: false, interrupt: false, harness_status: false };
      }
      if (myGen !== gen) return;
      featuresGen = myGen;
      agentFeatures.set(f);
      // Now known as 0.51 (or not): follow a 0.50 project's session, or check a stale own one.
      checkStaleSession();
      followProjectSession();
    }
    if (agentFeatures()?.harness_status) {
      await backend.harnessStatus().then((h) => harnesses.set(h.harnesses), quiet);
    }
  }

  /** 0.50 agent.state: patches the agent's state, state_since and needs_input (a re-fetch only
   * for an agent the board does not have). */
  function applyAgentState(e: Extract<JgEvent, { type: "agent_state" }>): void {
    const b = board();
    const id = e.agent;
    const i = b && id ? b.agents.findIndex((a) => a.id === id || a.name === id) : -1;
    if (!b || i < 0) {
      scheduleTeam();
      return;
    }
    const cur = b.agents[i] as AgentSummary;
    const next: AgentSummary = {
      ...cur,
      state: e.state ?? null,
      state_since: e.since ?? cur.state_since ?? null,
      needs_input: e.state === "needs_input" ? (e.needs_input ?? null) : null,
    };
    // 0.52: last_tool, the live model, launch_model, permission_mode and context_budget ride in
    // the event's data (the bridge keeps them in `raw`), and `detail.pending` (stacked prompts).
    const data = (e.raw as { data?: Record<string, unknown> } | null | undefined)?.data;
    if (data && typeof data === "object") {
      for (const k of ["last_tool", "model", "launch_model", "permission_mode", "context_budget"] as const) {
        if (k in data) (next as Record<string, unknown>)[k] = data[k] ?? null;
      }
      const pending = (data.detail as { pending?: unknown } | null | undefined)?.pending;
      if (next.needs_input && typeof pending === "number") next.needs_input = { ...next.needs_input, pending };
    }
    if (e.delta?.agent) {
      const d = e.delta.agent;
      if (d.status !== undefined) next.status = d.status;
      if (d.context_used !== undefined) next.context_used = d.context_used;
    }
    const agents = [...b.agents];
    agents[i] = next;
    board.set({ ...b, agents });
  }

  /** Seeds `confirms` from the host's pending list. A confirm that came or went live
   * while the request was out wins over the (older) list; one the list no longer has
   * was resolved while events were missed and goes. No-op on a host without the tool. */
  async function refreshConfirms(): Promise<void> {
    if (!supports("events_history")) return;
    if (seeding === 0) {
      liveAdded.clear();
      liveResolved.clear();
    }
    seeding += 1;
    try {
      const now = Date.now();
      const seeded = (await backend.pendingConfirms())
        .map((c) => hostConfirmOf(c, now))
        .map((c) => (c?.pane ? { ...c, pane: qid(c.pane) } : c))
        .filter((c): c is HostConfirm => c !== null && !liveResolved.has(c.id));
      const ids = new Set(seeded.map((c) => c.id));
      const live = confirms().filter((c) => liveAdded.has(c.id) && !ids.has(c.id));
      confirms.set([...seeded, ...live]);
    } catch (e) {
      quiet(e);
    } finally {
      seeding -= 1;
    }
  }

  function applyConfirm(e: Extract<JgEvent, { type: "host" }>, receivedAt: number): void {
    const raw = e.raw ?? {};
    if (e.what === "confirm_pending") {
      const c0 = hostConfirmOf(raw, receivedAt);
      if (!c0) return;
      const c = c0.pane ? { ...c0, pane: qid(c0.pane) } : c0;
      if (seeding > 0) liveAdded.add(c.id);
      if (!confirms().some((x) => x.id === c.id)) confirms.set([...confirms(), c]);
    } else if (e.what === "confirm_resolved") {
      const id = str(raw.id);
      if (!id) return;
      if (seeding > 0) liveResolved.add(id);
      if (confirms().some((x) => x.id === id)) confirms.set(confirms().filter((x) => x.id !== id));
    }
  }

  async function loadLayout(tab: string): Promise<LayoutInfo | null> {
    if (!supports("layout_get")) return null;
    try {
      const l = qualifyLayout(await backend.layoutGet(tab));
      layouts.set({ ...layouts(), [l.tab]: l });
      return l;
    } catch (e) {
      quiet(e);
      return null;
    }
  }

  /** 0.51: a layout (own session only) names its panes by bare id; the store keys them qualified,
   * so tabs, splits, focus and zoom match `panes()`. 0.50 hosts are left alone. */
  function qualifyLayout(l: LayoutInfo): LayoutInfo {
    if (!paneSessions()) return l;
    const node = (n: LayoutNode): LayoutNode => ({
      ...n,
      ...(n.pane ? { pane: qid(n.pane) } : {}),
      ...(n.children ? { children: n.children.map(node) } : {}),
    });
    return {
      ...l,
      panes: (l.panes ?? []).map(qid),
      focused_pane: l.focused_pane ? qid(l.focused_pane) : l.focused_pane,
      zoomed: l.zoomed ? qid(l.zoomed) : l.zoomed,
      root: node(l.root),
    };
  }

  function reloadLayouts(tab?: string | null): void {
    const known = Object.keys(layouts());
    for (const t of tab ? known.filter((x) => x === tab) : known) void loadLayout(t);
  }

  function patchPane(pane: string, patch: (p: Pane) => Pane): void {
    panes.set(panes().map((p) => (p.id === pane ? patch(p) : p)));
  }

  let teamsAt = 0;
  let teamsGen = -1;
  let teamsRunning: Promise<void> | null = null;
  /** Reads every running project's team (one team_status {project} each, one at a time: the stdio
   * server answers one call at a time, so a wider sweep is no faster and only queues the user's own
   * calls behind it; 2 at a time made an Open wait up to 2 × 470 ms, store.perf.test.tsx).
   * Throttled to `projectTeamsMinMs` per connection unless `force`; a sweep already running is
   * joined, even when forced. Failures leave that project out (its count is then unknown). */
  function refreshProjectTeams(force = false): Promise<void> {
    const read = backend.teamStatusOf?.bind(backend);
    if (!read || !online()) return Promise.resolve();
    if (teamsRunning) return teamsRunning;
    if (!force && teamsGen === gen && Date.now() - teamsAt < opt.projectTeamsMinMs) return Promise.resolve();
    teamsAt = Date.now();
    teamsGen = gen;
    const myGen = gen;
    const names = [...new Set(projects().filter((p) => p.running).map((p) => p.name))];
    const out: Record<string, ProjectTeam> = {};
    const run = async () => {
      for (const n of names) {
        await read(scopeOf(n) ?? n).then(
          (b) => {
            out[n] = { agents: liveAgents(b.agents ?? []), at: Date.now() };
            learnFromBoard(n, { ...b, agents: b.agents ?? [] });
          },
          () => undefined,
        );
        if (myGen !== gen) return;
      }
      projectTeams.set(out);
    };
    teamsRunning = run().finally(() => {
      teamsRunning = null;
    });
    return teamsRunning;
  }

  /** Live agents of `project`: the open board's for the current project, else its last team read; null when unknown. */
  function projectAgentCount(project: string): number | null {
    const b = board();
    if (b && currentProject() === project) return liveAgents(b.agents).length;
    const t = projectTeams()[project];
    return t ? t.agents.length : null;
  }

  async function refreshWorkspaces(): Promise<void> {
    const list = await backend.workspaces();
    if (switching() === null) workspaces.set(list);
  }
  async function refreshTabs(): Promise<void> {
    const list = await backend.tabs();
    if (switching() === null) tabs.set(list);
  }
  async function refreshPanes(): Promise<void> {
    if (switching() !== null) return;
    reloadLayouts();
    // 0.51: key every pane by `<session>/<pane>` (bare ids repeat across sessions); pane calls take it.
    const list = (await backend.panes()).map((p) => (p.qualified_id && p.id !== p.qualified_id ? { ...p, id: p.qualified_id } : p));
    if (switching() !== null) return;
    const ids = new Set(list.map((p) => p.id));
    batch(() => {
      panes.set(list);
      unread.set(unread().filter((id) => ids.has(id)));
      // A layout loaded before the host was known as 0.51 still has bare ids (qid is idempotent).
      if (paneSessions()) {
        const ls = layouts();
        if (Object.keys(ls).length) layouts.set(Object.fromEntries(Object.entries(ls).map(([k, l]) => [k, qualifyLayout(l)])));
      }
    });
    checkStaleSession();
  }

  /** pane_list again after pane/process events, `paneRefreshMs` after the last one (trailing). On a
   * 0.51 host it lists every session's panes (160 ms, 74 KB with 80 panes), serialized ahead of
   * every other call: a burst of events reads it once. */
  function schedulePanes(): void {
    if (paneListTimer !== undefined) clearTimeout(paneListTimer);
    paneListTimer = setTimeout(() => {
      paneListTimer = undefined;
      refreshPanes().catch(background);
    }, opt.paneRefreshMs);
  }

  /** Every snapshot (on connect and on reset). A failing slice keeps its old value. The open
   * project's snapshot goes first; every project's team is read after it (afterSnapshot), not
   * awaited, so its calls never queue the board's on the serial host. */
  async function refreshAll(): Promise<void> {
    loading.set(true);
    ledgerStale = true;
    const results = await Promise.allSettled([refreshProjects(), refreshTeam(), refreshWorkspaces(), refreshTabs(), refreshPanes(), refreshHost()]);
    loading.set(false);
    afterSnapshot();
    // Unforced: a new connection always sweeps; a reset or re-check within projectTeamsMinMs does not.
    refreshProjectTeams().catch(background);
    const bad = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (bad) background(bad.reason);
  }

  function scheduleTeam(): void {
    if (teamTimer !== undefined) return;
    teamTimer = setTimeout(() => {
      teamTimer = undefined;
      refreshTeam().catch(background);
    }, opt.teamDebounceMs);
  }

  function scheduleQueue(): void {
    if (queueTimer !== undefined || !supports("review_list")) return;
    queueTimer = setTimeout(() => {
      queueTimer = undefined;
      backend.reviewList().then((q) => reviewQueue.set(q), quiet);
    }, opt.teamDebounceMs);
  }

  /** Seeds `taskLedger` for `project` (once per project and connection). */
  async function refreshTaskLedger(project: string): Promise<void> {
    if (ledgerFor !== project) {
      ledgerFor = project;
      batch(() => {
        taskLedger.set({});
        taskFiles.set({});
      });
    }
    // 0.52: team_status tasks carry claimed_at / commit / files; no events_history reconstruction.
    // Before the board is read the host's kind is unknown: refreshTeam runs this again then.
    if (!board()) {
      ledgerStale = true;
      return;
    }
    if (!supports("events_history") || hostTaskDetail()) return;
    try {
      const list = await backend.taskLedger();
      if (ledgerFor !== project) return;
      // Live events that came while the request was out win over the (older) history.
      const next: Record<string, TaskLedger> = {};
      for (const t of list) if (t?.task) next[t.task] = t;
      taskLedger.set({ ...next, ...taskLedger() });
    } catch (e) {
      quiet(e);
    }
  }

  /** Keeps `taskLedger` current from a live task event. */
  function noteTaskEvent(e: Extract<JgEvent, { type: "ledger" }>): void {
    if (e.family !== "task" || !e.task) return;
    const claimed = e.kind === "task.claimed";
    const passed = e.kind === "task.done" || e.kind === "task.approval";
    if (!claimed && !passed) return;
    const at = ledgerSeconds(e.at);
    const prev = taskLedger()[e.task] ?? { task: e.task };
    const commit = (e.data as { commit?: unknown } | null | undefined)?.commit;
    const next: TaskLedger = claimed
      ? { task: e.task, claimed_at: at, claimed_by: e.agent ?? null, done_at: null, commit: null }
      : { ...prev, done_at: at, commit: typeof commit === "string" && commit ? commit : (prev.commit ?? null) };
    taskLedger.set({ ...taskLedger(), [e.task]: next });
    if (e.task in taskFiles()) {
      const f = { ...taskFiles() };
      delete f[e.task];
      taskFiles.set(f);
    }
  }

  /** 0.52: team_status tasks carry `claimed_at` / `commit` / `files` (the ledger and the diff
   * counts are only for older hosts). */
  function hostTaskDetail(): boolean {
    return (board()?.tasks ?? []).some((t) => "files" in t || "claimed_at" in t);
  }

  /** 0.52: reads the host's open lease requests (null before 0.52). */
  async function refreshLeaseRequests(): Promise<void> {
    if (!supports("lease_requests")) {
      hostLeaseRequests.set(null);
      return;
    }
    try {
      const list = await backend.leaseRequests();
      hostLeaseRequests.set(list.map(leaseRequestOfHost));
    } catch (e) {
      quiet(e);
    }
  }
  let leaseReqTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleLeaseRequests(): void {
    if (leaseReqTimer !== undefined || !supports("lease_requests")) return;
    leaseReqTimer = setTimeout(() => {
      leaseReqTimer = undefined;
      void refreshLeaseRequests();
    }, opt.teamDebounceMs);
  }

  const filesLoading = new Set<string>();
  /** Reads how many files `task` touched (its `diff {task}`) into `taskFiles`; cached until the
   * task is claimed or passes again. */
  async function loadTaskFiles(task: string): Promise<number | null> {
    const own = tasks().find((t) => t.id === task)?.files;
    if (typeof own === "number") return own;
    if (task in taskFiles()) return taskFiles()[task];
    if (filesLoading.has(task) || !supports("diff")) return null;
    filesLoading.add(task);
    try {
      const n = countDiffFiles(await backend.diff(task, 400_000));
      taskFiles.set({ ...taskFiles(), [task]: n });
      return n;
    } catch (e) {
      quiet(e);
      return null;
    } finally {
      filesLoading.delete(task);
    }
  }

  /** A task/review/agent/lease event: patch from its delta, else re-fetch the board. */
  function applyLedger(e: Extract<JgEvent, { type: "ledger" }>): void {
    const b = board();
    const next = b ? applyDelta(b, e) : null;
    if (!next) {
      // Delta-less task event (latency-052): move the card from the event's kind/agent now and
      // re-read team_status in the background for the rest, instead of after the debounce.
      const patched = b ? applyTaskEvent(b, e) : null;
      if (patched && patched !== b) {
        board.set(patched);
        afterTaskPatch(e, e.task!, patched);
      }
      scheduleTeam();
      return;
    }
    board.set(next);
    const d = deltaOf(e)!;
    if (d.agent) learnNames(projectKey(currentProject()), [[d.agent.id, d.agent.name]]);
    const id = d.task ? d.task.id : (e.task ?? null);
    if (!id || d.task === undefined) return;
    afterTaskPatch(e, id, next);
  }

  /** Reviews, the review queue and the open task detail after task `id` was patched in place. */
  function afterTaskPatch(e: Extract<JgEvent, { type: "ledger" }>, id: string, next: Board): void {
    const t = next.tasks.find((x) => x.id === id);
    const rest = reviews().filter((x) => x.id !== id);
    reviews.set(t && t.status === "approval" ? [...rest, t] : rest);
    if (e.family === "task" || e.family === "review") scheduleQueue();
    if (taskDetail()?.id === id) {
      backend.task(id).then((x) => {
        if (taskDetail()?.id === id) taskDetail.set(x);
      }, quiet);
    }
  }

  /**
   * BB-02: right after review_approve / review_reject, the task record, the reviews, the review
   * queue and the open drawer's detail are read again (the board's task event may come late or
   * carry no delta), so the drawer and the palette stop offering Approve at once.
   */
  function afterReview<T>(id: string, reply: T): T {
    backend.task(id).then((x) => {
      const b = board();
      if (b && b.tasks.some((t) => t.id === id)) board.set({ ...b, tasks: b.tasks.map((t) => (t.id === id ? { ...t, status: x.status ?? t.status } : t)) });
      const rest = reviews().filter((r) => r.id !== id);
      reviews.set(x.status === "approval" ? [...rest, x] : rest);
      if (taskDetail()?.id === id) taskDetail.set(x);
    }, quiet);
    if (supports("review_list")) backend.reviewList().then((q) => reviewQueue.set(q), quiet);
    return reply;
  }

  function setPaneStatus(pane: string, status: string | null | undefined): void {
    panes.set(
      panes().map((p) =>
        p.id === pane && p.agent
          ? { ...p, agent: { ...p.agent, status: status ?? undefined }, unseen: p.unseen || status === "done" || status === "error" }
          : p,
      ),
    );
  }

  function markUnread(pane: string): void {
    if (visiblePanes().includes(pane) || unread().includes(pane)) return;
    unread.set([...unread(), pane]);
  }

  /** Applies one batch of events. Exported for tests through the store. */
  function apply(events: JgEvent[], receivedAt = Date.now()): void {
    events = qualifyEvents(events);
    let ws = false;
    let tb = false;
    let pn = false;
    let pj = false;
    for (const e of events) {
      switch (e.type) {
        case "ledger":
          if (e.family !== "operator") {
            noteTaskEvent(e);
            applyLedger(e);
            if (e.kind === "lease.requested" || e.kind === "lease.released" || e.kind === "lease.kept") scheduleLeaseRequests();
          }
          break;
        case "workspace":
          ws = true;
          if (e.action === "created" || e.action === "closed") pj = true;
          break;
        case "tab":
          tb = true;
          break;
        case "pane":
          if (e.action === "closed" && e.pane) {
            // Dropped at once; the debounced re-read confirms it.
            const gone = e.pane;
            panes.set(panes().filter((p) => p.id !== gone));
            unread.set(unread().filter((id) => id !== gone));
          }
          pn = true;
          if (e.action === "created" || e.action === "closed") tb = true;
          break;
        case "pane_change": {
          const raw = e.raw ?? {};
          if (e.pane && e.what === "program_status_changed" && raw.program_status) {
            const ps = raw.program_status as ProgramStatus;
            patchPane(e.pane, (p) => ({ ...p, program_status: ps, unseen: p.unseen || ps.seen === false }));
          } else if (e.pane && e.what === "title" && typeof raw.title === "string") {
            patchPane(e.pane, (p) => ({ ...p, title: raw.title as string }));
          } else if (e.pane && e.what === "cwd" && typeof raw.cwd === "string") {
            patchPane(e.pane, (p) => ({ ...p, cwd: raw.cwd as string }));
          } else if (e.pane && e.what === "process" && typeof raw.state === "string") {
            // pane.process names the pane and the program: patch it, no pane_list.
            const name = typeof raw.name === "string" ? raw.name : null;
            const proc: PaneProcess | null =
              raw.state === "started" && name
              ? { name, cmdline: typeof raw.cmdline === "string" ? raw.cmdline : "", pid: typeof raw.pid === "number" ? raw.pid : 0 }
              : null;
            if (panes().some((p) => p.id === e.pane)) patchPane(e.pane, (p) => ({ ...p, process: proc }));
            else pn = true;
          } else if (e.what === "process") {
            pn = true;
          }
          break;
        }
        case "layout":
          if (e.tab) reloadLayouts(e.tab);
          tb = true;
          break;
        case "host":
          if (e.what === "confirm_pending" || e.what === "confirm_resolved") applyConfirm(e, receivedAt);
          if (e.what === "seen") {
            const seen = new Set((e.raw?.panes as string[] | undefined) ?? []);
            if (seen.size > 0) {
              panes.set(panes().map((p) => (seen.has(p.id) ? { ...p, unseen: false, program_status: p.program_status ? { ...p.program_status, seen: true } : p.program_status } : p)));
              unread.set(unread().filter((id) => !seen.has(id)));
            }
          }
          break;
        case "agent_state":
          applyAgentState(e);
          break;
        case "agent_status":
          if (e.pane) {
            setPaneStatus(e.pane, e.status);
            if (e.status && UNREAD_STATUSES.includes(e.status)) markUnread(e.pane);
          }
          scheduleTeam();
          break;
        default:
          break;
      }
    }
    if (ws) refreshWorkspaces().catch(background);
    if (tb) refreshTabs().catch(background);
    if (pn) schedulePanes();
    if (pj) refreshProjects().catch(background);
  }

  /** 0.51: the own session's events name panes by their bare id; the store keys them qualified.
   * Ids already qualified (another session's events) and 0.50 hosts are left alone. */
  function qualifyEvents(events: JgEvent[]): JgEvent[] {
    if (!paneSessions()) return events;
    return events.map((e) => {
      let out = e;
      if ("pane" in e && typeof e.pane === "string" && !e.pane.includes("/")) out = { ...e, pane: qid(e.pane) } as JgEvent;
      if (out.type === "host" && out.what === "seen" && Array.isArray(out.raw?.panes)) {
        out = { ...out, raw: { ...out.raw, panes: (out.raw.panes as unknown[]).map((p) => (typeof p === "string" ? qid(p) : p)) } };
      }
      return out;
    });
  }

  /** Buffers a batch and hands it to the listeners, before the store applies it:
   * listeners see the panes as they were when the event arrived. A throwing
   * listener is reported and never stops the loop. */
  function deliver(events: JgEvent[]): void {
    const at = Date.now();
    recent.push({ at, events });
    if (recent.length > opt.eventBuffer) recent = recent.slice(recent.length - opt.eventBuffer);
    for (const fn of [...listeners]) {
      try {
        fn(events, at);
      } catch (e) {
        fail(e);
      }
    }
  }

  async function eventLoop(myGen: number): Promise<void> {
    let cursor: string | null = null;
    while (running && myGen === gen) {
      try {
        const b = await backend.nextEvents(cursor, EVENT_KINDS, opt.eventTimeoutSec);
        if (!running || myGen !== gen) return;
        cursor = b.cursor;
        if (b.reset) {
          await refreshAll();
        } else if (b.events.length > 0) {
          const evs = qualifyEvents(b.events);
          deliver(evs);
          apply(evs);
        }
      } catch (e) {
        if (!running || myGen !== gen) return;
        background(e);
        await sleep(opt.eventRetryMs);
      }
    }
  }

  function wentOnline(): void {
    gen += 1;
    const myGen = gen;
    // Poll first, then take the snapshot, so no event falls between them.
    void eventLoop(myGen);
    void refreshAll();
  }

  async function connLoop(): Promise<void> {
    let last = backend.connState();
    conn.set(last);
    if (last.state === "online") wentOnline();
    while (running) {
      let next: ConnState;
      try {
        next = await backend.nextConnState(last, 30000);
      } catch (e) {
        background(e);
        await sleep(opt.eventRetryMs);
        continue;
      }
      if (!running) return;
      if (JSON.stringify(next) === JSON.stringify(last)) {
        // A long-poll that times out returns the same state; never spin.
        await sleep(250);
        continue;
      }
      const was = last.state === "online";
      last = next;
      conn.set(next);
      // The connection reports the scope it was given: the root path the store resolved, not news.
      if (next.project !== undefined && next.project !== currentProject() && next.project !== sentScope) currentProject.set(next.project);
      if (next.state === "online" && !was) wentOnline();
      if (next.state !== "online" && was) gen += 1;
    }
  }

  // --- pane poller ---

  async function readPane(id: string): Promise<void> {
    if (reading.has(id) || switching() !== null) return;
    reading.add(id);
    try {
      const text = await backend.paneRead(id, opt.paneLines);
      if (switching() === null && paneText()[id] !== text) paneText.set({ ...paneText(), [id]: text });
    } catch (e) {
      background(e);
    } finally {
      reading.delete(id);
    }
  }

  function paneTick(): void {
    tick += 1;
    if (!online()) return;
    const visible = new Set(visiblePanes());
    for (const id of watched.keys()) {
      if (visible.has(id) || tick % opt.hiddenEvery === 0) void readPane(id);
    }
  }

  // --- actions ---

  /** Runs an action, tracking it in `pending`; errors go to `lastError` (the error toast) and
   * reject. `explained`: errors the calling view shows itself (in its own words) skip the toast. */
  async function act<T>(name: string, fn: () => Promise<T>, explained?: (e: unknown) => boolean): Promise<T> {
    if (!canAct()) {
      const e = new Error(online() ? "read-only: actions are disabled" : "not connected");
      fail(e, true);
      throw e;
    }
    pending.set([...pending(), name]);
    try {
      return await fn();
    } catch (e) {
      if (explained?.(e)) throw e;
      fail(e, true);
      if (lastError() === message(e)) lastRetry.set(() => act(name, fn, explained));
      throw e;
    } finally {
      pending.set(pending().filter((p) => p !== name));
    }
  }

  /** The open project's panes (board panes left out), focused first: where a new shell splits from. */
  function openProjectPanes(): Pane[] {
    const mine = projectPanes();
    return [...mine.filter((p) => p.focused), ...mine.filter((p) => !p.focused)];
  }
  /** The open project's panes (board panes left out) in pane list order: by its root and candi
   * session when the project list knows it, else by name. */
  function projectPanes(): Pane[] {
    // Connected with no project named: the project the board is for (as the sidebar shows it).
    const open = openProject() ?? findProject(projects(), board()?.project);
    const name = currentProject() ?? open?.name ?? null;
    const mine = panes().filter((p) => {
      if (p.kind === "board") return false;
      if (open) return projectOfPane(projects(), p, session())?.path === open.path;
      return !!name && (p.agent?.project === name || p.project === name);
    });
    return mine;
  }
  /**
   * The pane id a pane_split / tab_create reply names, keyed as the store keys panes. The host
   * passes candi's reply through: pane_split `{type: "pane_info", pane: {pane_id, ...}}`,
   * tab_create `{type: "tab_created", root_pane: {pane_id, ...}, tab: {...}}`. Flat string
   * fields are read too.
   */
  function newPaneOf(reply: unknown, from: string | null): string | null {
    const r = (reply && typeof reply === "object" ? reply : {}) as Record<string, unknown>;
    const idOf = (x: unknown): unknown => {
      if (typeof x === "string") return x;
      const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      return o.qualified_id ?? o.pane_id ?? o.id;
    };
    const raw = [r.qualified_id, idOf(r.pane), idOf(r.root_pane), idOf(r.new_pane), r.pane_id, r.id].find(
      (x): x is string => typeof x === "string" && x.length > 0,
    );
    if (!raw) return null;
    // A bare id from a split lives in the source pane's session; from tab_create, in the own one.
    const src = from?.includes("/") ? from.slice(0, from.indexOf("/")) : null;
    return src ? qualifyPane(raw, src) : qid(raw);
  }
  /** How much of its tab's width `p` has (0..1): from the tab's layout when it is loaded, else
   * an even share of the tab's panes (a guess: layouts of other sessions cannot be read). */
  function widthShare(p: Pane): number {
    const l = p.tab ? layouts()[p.tab] : undefined;
    const walk = (n: LayoutNode, w: number): number | null => {
      if (n.type === "pane") return n.pane === p.id ? w : null;
      const kids = n.children ?? [];
      const r = Math.min(0.9, Math.max(0.1, n.ratio ?? 0.5));
      for (let i = 0; i < kids.length; i++) {
        const share = n.direction === "right" ? (kids.length === 2 ? (i === 0 ? r : 1 - r) : 1 / kids.length) : 1;
        const hit = walk(kids[i], w * share);
        if (hit !== null) return hit;
      }
      return null;
    };
    const fromLayout = l ? walk(l.root, 1) : null;
    if (fromLayout !== null) return fromLayout;
    const inTab = p.tab ? panes().filter((x) => x.tab === p.tab && x.session === p.session).length : 1;
    return 1 / Math.max(1, inTab);
  }
  /**
   * "New shell": a plain shell in the open project's candi space, cwd = the project root, with a
   * usable width (checked on a real host: splitting the focused pane again and again left a
   * ~30-column shell).
   * - The project's panes live in the operator's own session: tab_create (label "shell") in the
   *   project's workspace, a whole tab wide.
   * - Another session (tab_create cannot reach it): pane_split of the project's widest pane,
   *   stacked below it ("down") so the shell keeps that width.
   * - The project has no pane here: tab_create with no workspace (the operator's own session).
   * Resolves with the new pane's id (null when the reply names none) after the pane list is re-read.
   */
  async function newShell(): Promise<string | null> {
    // 0.54: titled "shell N" so it shows by name in candi and pane_list (older hosts: not sent).
    const name = nextShellName(panes());
    // 0.53: a shell this connection owns (typing, resize and close need no candi confirm), in the
    // scoped project's workspace at its root.
    if (agentFeatures()?.shell && supports("pane_open_shell")) {
      const r = await act("newShell", () => backend.paneOpenShell(undefined, undefined, undefined, name));
      const id = r.qualified_id || (r.pane ? qid(r.pane) : null);
      if (id) ownedPanes.set([...ownedPanes().filter((x) => x !== id), id]);
      await refreshPanes().catch(background);
      return id;
    }
    const root = openProject()?.path ?? currentRoot() ?? scopeOf(currentProject()) ?? findProject(projects(), board()?.project)?.path;
    const cwd = root && isPath(root) ? root : undefined;
    const mine = openProjectPanes();
    const own = (p: Pane) => !p.session || !session() || p.session === session();
    const canTab = supports("tab_create");
    const canSplit = supports("pane_split");
    let from: string | null = null;
    let reply: unknown;
    if (mine.length > 0 && canTab && (own(mine[0]) || !canSplit)) {
      const ws = mine[0].workspace ?? undefined;
      const bare = ws?.includes("/") ? ws.slice(ws.lastIndexOf("/") + 1) : ws;
      reply = await act("newShell", () => backend.tabCreate("shell", cwd, own(mine[0]) ? bare : undefined, undefined, name));
    } else if (mine.length > 0 && canSplit) {
      // Widest first; the focused pane (first in `mine`) wins a tie.
      const best = mine.reduce((a, b) => (widthShare(b) > widthShare(a) + 1e-6 ? b : a));
      from = best.id;
      reply = await act("newShell", () => backend.paneSplit(best.id, cwd, "down", name));
    } else {
      reply = await act("newShell", () => backend.tabCreate("shell", cwd, undefined, undefined, name));
    }
    const id = newPaneOf(reply, from);
    await refreshPanes().catch(background);
    return id;
  }
  /**
   * Close shell: pane_close (the caller confirms first), then drops it from the pane list. Only
   * after the host said yes: a refusal (a shell pane needs a candi confirm, `confirm_nobody` with
   * nobody attached) rejects and the pane stays.
   */
  async function paneClose(pane: string): Promise<void> {
    // The Close shell dialog explains a refusal (closeShellSpec): no toast on top of it.
    await act(`paneClose:${pane}`, () => backend.paneClose(pane), isConfirmRefusal);
    batch(() => {
      panes.set(panes().filter((p) => p.id !== pane));
      unread.set(unread().filter((id) => id !== pane));
      if (ownedPanes().includes(pane)) ownedPanes.set(ownedPanes().filter((id) => id !== pane));
    });
    refreshPanes().catch(background);
  }

  const store = {
    backend,
    // signals (read: call; screens should not set them directly)
    conn,
    machines,
    sshSuggestions,
    stdioSupported,
    localAvailable,
    /** The local jonggrang binary's path ("This computer"), null when none was found. */
    localJonggrangPath: (): string | null => backend.localJonggrangPath(),
    projects,
    session,
    currentProject,
    /** The open project's root path (a name when the host's list does not know it yet). */
    projectRoot: (): string | null => currentRoot() ?? scopeOf(currentProject()),
    /** 0.51: the open project's candi session when panes are keyed by qualified id, else null. */
    paneSession: (): string | null => (paneSessions() ? (openProject()?.session ?? session()) : null),
    /** 0.51: whether this connection reaches every candi session's panes (no session switch). */
    paneSessions,
    /** The open project's session when the connection serves another one (its panes are not
     * listed here), else null. */
    projectSession,
    /** The session the connection is moving to, else null (pane slices are empty meanwhile). */
    switching,
    /** Whether the connection can follow a project into another session (ssh/local machines). */
    canFollowSession,
    sessions,
    board,
    reviews,
    taskDetail,
    workspaces,
    tabs,
    panes,
    paneText,
    unread,
    visiblePanes,
    pending,
    lastError,
    /** The last background failure (polling, snapshots, other projects' reads): shown quietly on
     * the Machines page, never as a toast. Null when none since connect. */
    backgroundError,
    /** The open project's refresh (team_status) keeps failing: N in a row or for longer than
     * `staleAfterMs`, while online. The desktop shows "Can't refresh <project>: <reason> · Retry"
     * over the greyed last data; null again after the next success. Background projects never set it. */
    refreshStale,
    /** Reads the open project's team again now (the stale banner's Retry). */
    retryRefresh: (): Promise<void> => refreshTeam().catch(background),
    loading,
    tools,
    grant,
    hostInfo,
    /** The last host_info round trip (ms), null until measured: the sidebar footer. */
    latencyMs,
    /** 0.50: which agent tools the host offers (null until read; all false on 0.49). */
    agentFeatures,
    /** 0.50: harness_status (null on an older host or until read). */
    harnesses,
    layouts,
    reviewQueue,
    gitStatus,
    confirms,
    /** Claim time, finish time and commit per task id (API gap 40); see `taskMeta`. */
    taskLedger,
    /** Files touched per task id, filled by `loadTaskFiles`. */
    taskFiles,
    /** What the board, drawer and rail show of a task beyond team_status: claimed (ms), who
     * claimed it (agent id), finished (ms), commit (short hash), files (after loadTaskFiles).
     * Each null when unknown. Reactive. */
    taskMeta: (task: string): TaskMeta => {
      const own = tasks().find((x) => x.id === task);
      // 0.52: team_status has claimed_at / commit / files; the gate time comes from task_get.
      if (own && ("files" in own || "claimed_at" in own)) {
        const d = taskDetail();
        const gateAt = d?.id === task && d.gate?.passed ? (d.gate.at ?? null) : null;
        return {
          claimedAt: typeof own.claimed_at === "number" ? own.claimed_at * 1000 : null,
          claimedBy: own.claimed_at != null ? (own.assignee ?? null) : null,
          doneAt: gateAt != null ? gateAt * 1000 : null,
          commit: own.commit ?? (d?.id === task ? (d.commit ?? null) : null),
          files: typeof own.files === "number" ? own.files : null,
        };
      }
      const t = taskLedger()[task];
      const f = taskFiles()[task];
      return {
        claimedAt: t?.claimed_at != null ? t.claimed_at * 1000 : null,
        claimedBy: t?.claimed_by ?? null,
        doneAt: t?.done_at != null ? t.done_at * 1000 : null,
        commit: t?.commit ?? null,
        files: f ?? null,
      };
    },
    loadTaskFiles,
    /** Reads task_ledger again for the open project (done with every snapshot). */
    refreshTaskLedger: () => refreshTaskLedger(projectKey(currentProject())),
    projectTeams,
    /** Whether `project`'s team_status has answered since connect (default: the current project).
     * Until it has, the board and the sidebar's agents show a loading state, not an empty team. */
    statusLoaded: (project?: string | null): boolean =>
      !!loadedStatus()[projectKey(project === undefined ? currentProject() : project)],
    /** An assignee as the UI names it: a live agent's name as is; a forgotten agent's id (`a31`)
     * as the name it last had, else "former agent". */
    agentName(assignee: string, project?: string | null): string {
      if (!isAgentId(assignee)) return assignee;
      const live = agents().find((a) => a.id === assignee);
      if (live?.name) return live.name;
      const p = projectKey(project === undefined ? currentProject() : project);
      return agentNames()[p]?.[assignee] ?? (p === "" ? null : agentNames()[""]?.[assignee]) ?? "former agent";
    },
    // derived
    unseenPanes,
    online,
    mode,
    canAct,
    agents,
    tasks,
    focusedWorkspace,
    unreadByWorkspace,

    /** Starts the connection watcher, the pane poller and loads machines. */
    start(): void {
      if (running) return;
      running = true;
      void refreshMachines();
      void loadSshSuggestions();
      void connLoop();
      paneTimer = setInterval(paneTick, opt.paneTickMs);
      latencyTimer = setInterval(() => pingLatency(), opt.latencyPingMs);
    },
    /** Stops every loop (the connection stays as it is). */
    stop(): void {
      running = false;
      gen += 1;
      if (paneTimer !== undefined) clearTimeout(paneTimer);
      if (teamTimer !== undefined) clearTimeout(teamTimer);
      if (queueTimer !== undefined) clearTimeout(queueTimer);
      if (paneListTimer !== undefined) clearTimeout(paneListTimer);
      paneListTimer = undefined;
      if (switchTimer !== undefined) clearTimeout(switchTimer);
      switchTimer = undefined;
      if (latencyTimer !== undefined) clearInterval(latencyTimer);
      latencyTimer = undefined;
      paneTimer = undefined;
      teamTimer = undefined;
      queueTimer = undefined;
      teamRefreshed();
    },
    refreshAll,
    refreshTeam,
    refreshMachines,
    refreshProjectTeams,
    projectAgentCount,
    /** Applies events as the loop would (tests, replays). */
    applyEvents: apply,
    /**
     * Subscribes `fn` to every event batch the loop receives (not resets).
     * By default it first replays the batches still in the ring buffer, so a
     * late subscriber sees what happened since connect. Returns unsubscribe.
     */
    onEvents(fn: StoreEventListener, options: OnEventsOptions = {}): () => void {
      if (options.replay !== false) {
        for (const b of recent) {
          try {
            fn(b.events, b.at);
          } catch (e) {
            fail(e);
          }
        }
      }
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** The ring buffer of recent event batches, oldest first (a copy). */
    recentEvents: (): ReceivedBatch[] => [...recent],
    clearError: () =>
      batch(() => {
        lastError.set(null);
        lastRetry.set(null);
      }),
    /** The action behind lastError, to run again (a toast's Retry), or null. */
    lastRetry,
    clearBackgroundError: () => backgroundError.set(null),

    // machines and connection
    async pair(ticket: string, code: string, name?: string): Promise<Machine> {
      const m = await backend.pair(ticket, code, name);
      await refreshMachines();
      return m;
    },
    async pairUri(uri: string, name?: string): Promise<Machine> {
      const m = await backend.pairUri(uri, name);
      await refreshMachines();
      return m;
    },
    async pairLite(addr: string, hostId: string, code: string, name?: string): Promise<Machine> {
      const m = await backend.pairLite(addr, hostId, code, name);
      await refreshMachines();
      return m;
    },
    inspectUri: (uri: string) => backend.inspectUri(uri),
    loadSshSuggestions,
    /** Saves an ssh machine (nothing is dialled) and refreshes the list. */
    async addSshMachine(target: string, label?: string, session?: string): Promise<Machine> {
      const m = await backend.addSshMachine(target.trim(), label?.trim() || undefined, session?.trim() || undefined);
      await refreshMachines();
      return m;
    },
    /** Whether "Install jonggrang on this host" can be offered: desktop, a local jonggrang, and a
     * core that runs `jonggrang machine install` (0.53). */
    canMachineInstall: (): boolean => !!backend.machineInstall && stdioSupported() === true && localAvailable(),
    /** Installs or updates jonggrang on the ssh host `target` (`jonggrang machine install`, 0.53).
     * Rejects with the reason; the caller shows it (no toast) and connects again on success. */
    machineInstall(target: string): Promise<MachineInstall> {
      if (!backend.machineInstall) return Promise.reject(new Error("unsupported: this core cannot install jonggrang on a host"));
      return backend.machineInstall(target.trim());
    },
    async addLocalMachine(label?: string): Promise<Machine> {
      const m = await backend.addLocalMachine(label?.trim() || undefined);
      await refreshMachines();
      return m;
    },
    /** Connects `machine`; the built-in "This computer" is saved first (on first use). */
    async connectMachine(machine: Machine, project?: string | null): Promise<void> {
      let name = machine.name;
      if (machine.store === "builtin") {
        name = (await backend.addLocalMachine()).name;
        await refreshMachines();
      }
      batch(() => {
        lastError.set(null);
        backgroundError.set(null);
      });
      openFresh(project);
      await backend.connect(name, sentScope);
    },
    async renameMachine(machine: string, name: string): Promise<Machine> {
      const m = await backend.renameMachine(machine, name.trim());
      await refreshMachines();
      return m;
    },
    /** Whether ssh/local machines can be scoped to a remote session in this build. */
    canSetSession: () => backend.canSetSession(),
    async setMachineSession(machine: string, session: string | null): Promise<Machine> {
      const m = await backend.setMachineSession(machine, session);
      await refreshMachines();
      return m;
    },
    async forget(machine: string): Promise<void> {
      await backend.forget(machine);
      await refreshMachines();
    },
    async connect(machine: string, project?: string | null): Promise<void> {
      batch(() => {
        lastError.set(null);
        backgroundError.set(null);
      });
      openFresh(project);
      await backend.connect(machine, sentScope);
    },
    disconnect(): void {
      backend.disconnect();
      ledgerFor = null;
      recent = [];
      tried.clear();
      staleChecked.clear();
      stoppedOwn.set(null);
      batch(() => {
        switching.set(null);
        board.set(null);
        workspaces.set([]);
        tabs.set([]);
        panes.set([]);
        paneText.set({});
        unread.set([]);
        tools.set([]);
        grant.set(null);
        hostInfo.set(null);
        latencyMs.set(null);
        agentFeatures.set(null);
        ownedPanes.set([]);
        harnesses.set(null);
        layouts.set({});
        reviewQueue.set(null);
        gitStatus.set(null);
        confirms.set([]);
        taskLedger.set({});
        taskFiles.set({});
        hostLeaseRequests.set(null);
        projectTeams.set({});
        loadedStatus.set({});
      });
    },
    reconnect: () => backend.reconnect(),
    /** Scopes the board to `project` and reloads it. */
    async setProject(project: string | null): Promise<void> {
      pick(project);
      scope(currentRoot() ?? project);
      if (!online()) return;
      // A project in another candi session: the connection follows it (its panes live there), and
      // the reconnect loads everything once it is online.
      checkStaleSession();
      followProjectSession();
      if (switching() === null) await refreshTeam().catch(fail);
    },
    /** Moves the connection to the open project's session now (the banner's Switch; also retries). */
    async followSession(): Promise<void> {
      const to = projectSession();
      if (!to) return;
      tried.delete(to);
      await switchSession(to);
    },
    async loadSessions(): Promise<void> {
      sessions.set(await backend.sessions());
    },

    // detail reads
    async openTask(id: string | null): Promise<void> {
      taskDetail.set(id ? await backend.task(id) : null);
    },
    diff: (task?: string, maxBytes?: number) => backend.diff(task, maxBytes),
    filesRead: (path: string, maxBytes?: number) => backend.filesRead(path, maxBytes),
    memorySearch: (query?: string, path?: string, limit?: number) => backend.memorySearch(query, path, limit),
    memoryGet: (id: string) => backend.memoryGet(id),
    report: (since?: string) => backend.report(since),

    // panes: poller and unread
    /** Polls the pane's text into `paneText` until the returned function is called. */
    watchPane(id: string): () => void {
      watched.set(id, (watched.get(id) ?? 0) + 1);
      void readPane(id);
      return () => {
        const n = (watched.get(id) ?? 1) - 1;
        if (n <= 0) watched.delete(id);
        else watched.set(id, n);
      };
    },
    /** The panes on screen now: polled at 4 Hz, and cleared from `unread`. */
    setVisiblePanes(ids: string[]): void {
      batch(() => {
        visiblePanes.set(ids);
        if (unread().some((id) => ids.includes(id))) unread.set(unread().filter((id) => !ids.includes(id)));
      });
    },
    /** Clears `pane` from the unread set and, on a 0.48 host, its `unseen` flag (mark_seen). */
    markSeen(pane: string): void {
      unread.set(unread().filter((id) => id !== pane));
      const p = panes().find((x) => x.id === pane);
      if (p?.unseen && online() && supports("mark_seen")) {
        patchPane(pane, (x) => ({ ...x, unseen: false }));
        // Best effort, never a toast: a 0.49 host over an older candi rejects it with
        // "Not found: candi pane.mark_seen: … unknown variant". Stop asking after the first refusal.
        if (!markSeenRefused) backend.markSeen({ pane }).catch(() => (markSeenRefused = true));
      }
    },
    isUnread: (pane: string) => unread().includes(pane),

    // actions
    taskAdd: (t: TaskAddInput) => act("taskAdd", () => backend.taskAdd(t)),
    taskCancel: (t: string, reason: string, replacedBy?: string) =>
      act(`taskCancel:${t}`, () => backend.taskCancel(t, reason, replacedBy)),
    taskRetry: (t: string) => act(`taskRetry:${t}`, () => backend.taskRetry(t)),
    agentAdd: (a: AgentAddInput) => act("agentAdd", () => backend.agentAdd(a)),
    agentStop: (a: string) => act(`agentStop:${a}`, () => backend.agentStop(a)),
    agentRestart: (a: string) => act(`agentRestart:${a}`, () => backend.agentRestart(a)),
    agentPrompt: (a: string, text: string, wait?: number, how?: AgentPromptOptions) =>
      act(`agentPrompt:${a}`, () => (how ? backend.agentPrompt(a, text, wait, how) : backend.agentPrompt(a, text, wait))),
    // 0.50 agent API (see agentFeatures; a 0.49 host rejects these)
    agentTranscript: (a: string, after?: string | null, limit?: number) => backend.agentTranscript(a, after, limit),
    agentPromptList: (a?: string) => backend.agentPromptList(a),
    agentPromptCancel: (id: number) => act(`agentPromptCancel:${id}`, () => backend.agentPromptCancel(id)),
    agentPromptSendNow: (id: number, interrupt?: boolean) => act(`agentPromptSendNow:${id}`, () => backend.agentPromptSendNow(id, interrupt)),
    agentInterrupt: (a: string, pane?: string) => act(`agentInterrupt:${a}`, () => backend.agentInterrupt(a, pane)),
    /** Re-reads harness_status (first run's re-check). */
    refreshHarnesses: async (): Promise<HarnessInfo[] | null> => {
      if (!agentFeatures()?.harness_status) return null;
      const h = await backend.harnessStatus();
      harnesses.set(h.harnesses);
      return h.harnesses;
    },
    reviewApprove: (t: string, note?: string) => act(`reviewApprove:${t}`, async () => afterReview(t, await backend.reviewApprove(t, note))),
    reviewReject: (t: string, reason: string) => act(`reviewReject:${t}`, async () => afterReview(t, await backend.reviewReject(t, reason))),
    /** `opts.refusalShown`: the caller shows a candi-confirm refusal itself (the terminal's
     * banner), so it raises no error toast. */
    paneSend: (p: string, text: string, enter?: boolean, opts?: { refusalShown?: boolean }) =>
      act(`paneSend:${p}`, () => backend.paneSend(p, text, enter), opts?.refusalShown ? isConfirmRefusal : undefined),
    paneKeys: (p: string, keys: string[], opts?: { refusalShown?: boolean }) =>
      act(`paneKeys:${p}`, () => backend.paneKeys(p, keys), opts?.refusalShown ? isConfirmRefusal : undefined),
    /** 0.53: raw terminal input to the pane (pane_write); `opts` as paneSend. */
    paneWrite: (p: string, data: string, opts?: { refusalShown?: boolean }) =>
      act(`paneWrite:${p}`, () => backend.paneWrite(p, data), opts?.refusalShown ? isConfirmRefusal : undefined),
    /** 0.53: sizes a shell this connection opened (pane_resize). Never any other pane: candi sizes
     * agent panes and the user's shells from the tab every attached client shares, and a resize
     * there makes every harness in the tab repaint (the scroll jump). Errors stay quiet (the shell
     * keeps its size): no toast for a resize. A `[refused]` answer (0.54: data.code refused, a pane
     * the host no longer counts as ours) is dropped outright, not even a background status. */
    paneResize: (p: string, cols: number, rows: number): Promise<unknown> =>
      canAct() && ownedPanes().includes(p)
        ? backend.paneResize(p, cols, rows).catch((e: unknown) => (/\[refused\]|^refused:/.test(message(e)) ? undefined : background(e), undefined))
        : Promise.resolve(undefined),
    /** 0.53: whether typing goes raw through pane_write (paneWrite). */
    canWrite,
    /** 0.53: shells this connection opened; ownsPane(p): typing / resize / close need no confirm. */
    ownedPanes,
    ownsPane: (p: string | null | undefined): boolean => !!p && ownedPanes().includes(p),
    paneZoom: (p: string, m?: ZoomMode) => act(`paneZoom:${p}`, () => backend.paneZoom(p, m)),
    paneFocus: (p: string) => act(`paneFocus:${p}`, () => backend.paneFocus(p)),
    /** The open project's panes (no board), by its root and session: never another project's. */
    projectPanes,
    /** A plain shell in the open project (pane_split, else tab_create "shell"); resolves with its pane id. */
    newShell,
    /** pane_close, then the pane leaves the list (confirm first: it ends the shell). */
    paneClose,
    tabFocus: (t: string) => act(`tabFocus:${t}`, () => backend.tabFocus(t)),
    workspaceFocus: (w: string) => act(`workspaceFocus:${w}`, () => backend.workspaceFocus(w)),
    layoutApply: (tab: string, preset?: LayoutPreset, boardAt?: BoardPlacement) =>
      act(`layoutApply:${tab}`, () => backend.layoutApply(tab, preset, boardAt)),

    // --- 0.48 (an older host rejects with `unsupported:`; see isUnsupported / supports) ---
    supports,
    refreshHost,
    /** Re-seeds `confirms` from the host's pending list (done with every snapshot). */
    refreshConfirms,
    /** Loads a tab's split tree into `layouts` (null on an older host). */
    loadLayout,
    /**
     * Watches a pane live (snapshot, then data / resize, last exit | lagged |
     * end | error). Returns stop. On `error` starting `unsupported:` fall back
     * to `watchPane` / `paneReadAnsi`.
     */
    streamPane: (pane: string, onEvent: (e: PaneStreamEvent) => void, scrollback?: number) =>
      backend.paneStream(pane, onEvent, scrollback),
    paneReadAnsi: (pane: string, options?: PaneReadOptions) => backend.paneReadAnsi(pane, options),
    keyNames: () => backend.keyNames(),
    isValidKey: (key: string) => backend.isValidKey(key),
    /** mark_seen for a workspace or everything (`markSeen(pane)` does one pane). */
    markSeenHost: async (input: { workspace?: string; all?: boolean; notifications?: boolean }) => {
      await backend.markSeen(input);
    },
    filesList: (o?: FilesListOptions) => backend.filesList(o),
    grep: (pattern: string, o?: GrepOptions) => backend.grep(pattern, o),
    async refreshGit(): Promise<GitStatus> {
      const g = await backend.gitStatus();
      gitStatus.set(g);
      return g;
    },
    gitLog: (n?: number, offset?: number, path?: string) => backend.gitLog(n, offset, path),
    gitBranches: (remotes?: boolean) => backend.gitBranches(remotes),
    gitDiff: (o?: GitDiffOptions) => backend.gitDiff(o),
    async refreshReviewQueue(): Promise<ReviewQueue> {
      const q = await backend.reviewList();
      reviewQueue.set(q);
      return q;
    },
    /** Pairs with progress; refreshes machines when it succeeds. */
    pairWithProgress(how: PairRequest, onStep: (s: PairStep) => void): PairHandle {
      const h = backend.pairWithProgress(how, onStep);
      return {
        done: handled(
          h.done.then(async (m) => {
            await refreshMachines();
            return m;
          }),
        ),
        cancel: h.cancel,
      };
    },
    async splitResize(pane: string, ratio?: number, delta?: number): Promise<LayoutInfo> {
      const l = qualifyLayout(await act(`splitResize:${pane}`, () => backend.splitResize(pane, ratio, delta)));
      layouts.set({ ...layouts(), [l.tab]: l });
      return l;
    },
    tabRename: (tab: string, label: string) => act(`tabRename:${tab}`, () => backend.tabRename(tab, label)),
    tabMove: (tab: string, position: number) => act(`tabMove:${tab}`, () => backend.tabMove(tab, position)),
    gitStage: (paths: string[]) => act("gitStage", () => backend.gitStage(paths)),
    gitUnstage: (paths: string[]) => act("gitUnstage", () => backend.gitUnstage(paths)),
    gitCommit: (msg: string) => act("gitCommit", () => backend.gitCommit(msg)),
    gitBranchSwitch: (branch: string, create?: boolean) => act(`gitBranchSwitch:${branch}`, () => backend.gitBranchSwitch(branch, create)),
    sessionCreate: (name: string) => act("sessionCreate", () => backend.sessionCreate(name)),
    sessionRename: (session: string, name: string) => act(`sessionRename:${session}`, () => backend.sessionRename(session, name)),
    sessionKill: (session: string, deleteState?: boolean) => act(`sessionKill:${session}`, () => backend.sessionKill(session, deleteState)),
    /** `gate_log` (0.49): the end of a task's newest gate log (rejects `no gate log …` or `unsupported:`). */
    gateLog: (task: string, maxBytes?: number) => backend.gateLog(task, maxBytes),
    /** 0.52: the host answers lease requests (`lease_requests` listed); older hosts: no calls. */
    hostLeaseRequestsOn: (): boolean => hostLeaseRequests() !== null,
    /** 0.52 `lease_release`: releases `req.glob` of `req.task` for its holder (`commit`: commit the
     * task's touched files there first, which asks a host confirm). */
    async leaseRelease(req: LeaseRequest, commit = false): Promise<unknown> {
      if (!req.task) throw new Error("lease request names no task");
      const r = await act(`leaseRelease:${req.id}`, () => backend.leaseRelease(req.task!, req.glob, commit));
      await refreshLeaseRequests();
      return r;
    },
    /** 0.52 `lease_keep`: declines the request; the requester is told `reason`. */
    async leaseKeep(req: LeaseRequest, reason: string): Promise<unknown> {
      if (req.hostId == null) throw new Error("not a host lease request");
      const r = await act(`leaseKeep:${req.id}`, () => backend.leaseKeep(req.hostId!, reason));
      await refreshLeaseRequests();
      return r;
    },
    refreshLeaseRequests,
  };

  // --- v4 agent model (agentModel.ts): status, needs-input, transcript, attention, queue ---
  const model = createAgentModel(
    {
      agents,
      tasks,
      panes,
      projectRoot: store.projectRoot,
      paneSession: store.paneSession,
      paneText,
      visiblePanes,
      confirms,
      reviewQueue,
      online,
      canAct,
      onEvents: store.onEvents,
      watchPane: store.watchPane,
      paneRead: (p, l, s) => backend.paneRead(p, l, s),
      paneKeys: store.paneKeys,
      paneSend: store.paneSend,
      agentPrompt: store.agentPrompt,
      features: agentFeatures,
      agentTranscript: store.agentTranscript,
      agentPromptList: store.agentPromptList,
      agentPromptCancel: store.agentPromptCancel,
      agentPromptSendNow: store.agentPromptSendNow,
      agentInterrupt: store.agentInterrupt,
      hostLeaseRequests,
      fail,
    },
    opt.model,
  );
  afterSnapshot = () => model.checkAll();
  const { startModel, stopModel, clearModel, diagSizes: modelSizes, ...modelApi } = model;
  return {
    ...store,
    ...modelApi,
    /** Entry counts of the store's and the model's caches (diag.ts logs them during a soak). */
    diagSizes(): Record<string, number> {
      let paneChars = 0;
      for (const t of Object.values(paneText())) paneChars += t.length;
      return {
        "store.recent": recent.length,
        "store.listeners": listeners.size,
        "store.watched": watched.size,
        "store.paneText": Object.keys(paneText()).length,
        "store.paneTextChars": paneChars,
        "store.pending": pending().length,
        "store.panes": panes().length,
        "store.projectTeams": Object.keys(projectTeams()).length,
        "store.taskLedger": Object.keys(taskLedger()).length,
        ...modelSizes(),
      };
    },
    start(): void {
      store.start();
      startModel();
    },
    stop(): void {
      stopModel();
      store.stop();
    },
    disconnect(): void {
      store.disconnect();
      clearModel();
    },
  };
}

/** A task's data beyond team_status (`store.taskMeta`). Times in epoch ms; null when unknown. */
/** A background failure as the Machines page shows it: the text, when it last happened (ms) and
 * how many times in a row. */
interface TeamFailure {
  project: string;
  text: string;
  since: number;
  count: number;
  shown: boolean;
}

/** The open project's refresh keeps failing: the stale banner over the last data. */
export interface RefreshStale {
  /** The open project as the store holds it (a name, or a root path). */
  project: string;
  /** The failure, shortened to one line. */
  reason: string;
  /** When it started failing (ms). */
  since: number;
  /** Failures in a row. */
  count: number;
}

/** First line of an error, without a `code:` prefix, at most 80 characters. */
export function shortReason(text: string): string {
  let line = (text.split("\n").find((l) => l.trim() !== "") ?? text).trim();
  line = line.replace(/^[a-z_]+:\s+/, "");
  return line.length > 80 ? `${line.slice(0, 79)}…` : line || "unknown error";
}

export interface BackgroundError {
  text: string;
  at: number;
  count: number;
}

export interface TaskMeta {
  claimedAt: number | null;
  claimedBy: string | null;
  doneAt: number | null;
  commit: string | null;
  files: number | null;
}

/** Unix seconds from a ledger event's `at` (seconds, or an RFC 3339 string); null when absent. */
export function ledgerSeconds(at: unknown): number | null {
  if (typeof at === "number" && Number.isFinite(at)) return at;
  if (typeof at === "string" && at) {
    const ms = Date.parse(at);
    return Number.isFinite(ms) ? ms / 1000 : null;
  }
  return null;
}

/** A 0.52 `lease_requests` entry as the model's LeaseRequest (`at` in ms). */
export function leaseRequestOfHost(r: HostLeaseRequest): LeaseRequest {
  const at = ledgerSeconds(r.at);
  return {
    id: `host:${r.id}`,
    hostId: r.id,
    from: r.from_agent || r.from_task || "an agent",
    glob: r.glob || r.path || "",
    path: r.path ?? null,
    task: r.to_task ?? null,
    reason: r.reason ?? null,
    at: at != null ? at * 1000 : null,
  };
}

/** Files in a unified diff (`diff --git` headers; `+++ ` lines when there are none). */
export function countDiffFiles(diff: string): number {
  const git = diff.match(/^diff --git /gm)?.length ?? 0;
  if (git > 0) return git;
  return diff.match(/^\+\+\+ /gm)?.length ?? 0;
}

// The client store: reactive state (NSH signals) over a Backend, kept
// current by an event loop (events_wait long-poll), plus a pane content
// poller and the app-side unread set (screens.md 1.2 fallback for G4).
//
// Rules (AGENTS.md, screens.md section 0):
// - Snapshots on connect and on `reset: true`.
// - Ledger events carry only ids: re-fetch team_status (debounced).
// - candi events re-fetch their own slice (workspaces / tabs / panes).
// - `pane.agent_status_changed` patches the pane in place and may mark it unread.

import { batch, computed, signal } from "nsh";
import type { Backend } from "./backend";
import type {
  AgentAddInput,
  Board,
  BoardPlacement,
  ConnState,
  JgEvent,
  LayoutPreset,
  Machine,
  Pane,
  Project,
  SessionList,
  Tab,
  TaskAddInput,
  TaskDetail,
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
  hiddenEvery?: number;
  /** events_wait timeout (s). */
  eventTimeoutSec?: number;
  /** Wait before polling events again after an error (ms). */
  eventRetryMs?: number;
  /** Lines read per pane. */
  paneLines?: number;
  /** Most recent event batches kept for `onEvents` replay (oldest dropped). */
  eventBuffer?: number;
}

const DEFAULTS: Required<StoreOptions> = {
  teamDebounceMs: 250,
  paneTickMs: 250, // 4 Hz for visible panes
  hiddenEvery: 4, // 1 Hz otherwise
  eventTimeoutSec: 25,
  eventRetryMs: 2000,
  paneLines: 200,
  eventBuffer: 200,
};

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
export const EVENT_KINDS = ["task", "review", "agent", "lease", "workspace", "tab", "pane"];

/** Agent statuses that mark a pane unread when it is not visible. */
export const UNREAD_STATUSES = ["done", "error", "blocked"];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Store = ReturnType<typeof createStore>;

/** A store over `backend`. Call `start()` once; screens read its signals. */
export function createStore(backend: Backend, options: StoreOptions = {}) {
  const opt = { ...DEFAULTS, ...options };

  // --- state ---
  const conn = signal<ConnState>({ state: "idle", machine: null, project: null });
  const machines = signal<Machine[]>([]);
  const projects = signal<Project[]>([]);
  const session = signal<string | null>(null);
  const currentProject = signal<string | null>(null);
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
  const loading = signal(false);

  // --- derived ---
  const online = computed(() => conn().state === "online");
  const mode = computed(() => conn().mode ?? null);
  /** False in read-only mode: screens hide every action. */
  const canAct = computed(() => online() && mode() !== "read-only");
  const agents = computed(() => board()?.agents ?? []);
  const tasks = computed(() => board()?.tasks ?? []);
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
  let paneTimer: number | undefined;
  let tick = 0;
  const watched = new Map<string, number>(); // pane → watchers
  const reading = new Set<string>();
  const listeners = new Set<StoreEventListener>();
  let recent: ReceivedBatch[] = []; // ring buffer of the last `eventBuffer` batches

  function fail(e: unknown): void {
    lastError.set(message(e));
  }

  async function refreshMachines(): Promise<void> {
    try {
      machines.set(await backend.machines());
    } catch (e) {
      fail(e);
    }
  }

  async function refreshProjects(): Promise<void> {
    const p = await backend.projects();
    batch(() => {
      projects.set(p.projects);
      session.set(p.session ?? null);
    });
  }

  async function refreshTeam(): Promise<void> {
    const [b, r] = await Promise.all([backend.teamStatus(), backend.reviews()]);
    batch(() => {
      board.set(b);
      reviews.set(r);
    });
    const open = taskDetail();
    if (open) taskDetail.set(await backend.task(open.id));
  }

  async function refreshWorkspaces(): Promise<void> {
    workspaces.set(await backend.workspaces());
  }
  async function refreshTabs(): Promise<void> {
    tabs.set(await backend.tabs());
  }
  async function refreshPanes(): Promise<void> {
    const list = await backend.panes();
    const ids = new Set(list.map((p) => p.id));
    batch(() => {
      panes.set(list);
      unread.set(unread().filter((id) => ids.has(id)));
    });
  }

  /** Every snapshot (on connect and on reset). A failing slice keeps its old value. */
  async function refreshAll(): Promise<void> {
    loading.set(true);
    const results = await Promise.allSettled([
      refreshProjects(),
      refreshTeam(),
      refreshWorkspaces(),
      refreshTabs(),
      refreshPanes(),
    ]);
    loading.set(false);
    const bad = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (bad) fail(bad.reason);
  }

  function scheduleTeam(): void {
    if (teamTimer !== undefined) return;
    teamTimer = setTimeout(() => {
      teamTimer = undefined;
      refreshTeam().catch(fail);
    }, opt.teamDebounceMs);
  }

  function setPaneStatus(pane: string, status: string | null | undefined): void {
    panes.set(
      panes().map((p) => (p.id === pane && p.agent ? { ...p, agent: { ...p.agent, status: status ?? undefined } } : p)),
    );
  }

  function markUnread(pane: string): void {
    if (visiblePanes().includes(pane) || unread().includes(pane)) return;
    unread.set([...unread(), pane]);
  }

  /** Applies one batch of events. Exported for tests through the store. */
  function apply(events: JgEvent[]): void {
    let ws = false;
    let tb = false;
    let pn = false;
    let pj = false;
    for (const e of events) {
      switch (e.type) {
        case "ledger":
          if (e.family !== "operator") scheduleTeam();
          break;
        case "workspace":
          ws = true;
          if (e.action === "created" || e.action === "closed") pj = true;
          break;
        case "tab":
          tb = true;
          break;
        case "pane":
          pn = true;
          if (e.action === "created" || e.action === "closed") tb = true;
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
    if (ws) refreshWorkspaces().catch(fail);
    if (tb) refreshTabs().catch(fail);
    if (pn) refreshPanes().catch(fail);
    if (pj) refreshProjects().catch(fail);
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
          deliver(b.events);
          apply(b.events);
        }
      } catch (e) {
        if (!running || myGen !== gen) return;
        fail(e);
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
        fail(e);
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
      if (next.project !== undefined && next.project !== currentProject()) currentProject.set(next.project);
      if (next.state === "online" && !was) wentOnline();
      if (next.state !== "online" && was) gen += 1;
    }
  }

  // --- pane poller ---

  async function readPane(id: string): Promise<void> {
    if (reading.has(id)) return;
    reading.add(id);
    try {
      const text = await backend.paneRead(id, opt.paneLines);
      if (paneText()[id] !== text) paneText.set({ ...paneText(), [id]: text });
    } catch (e) {
      fail(e);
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

  /** Runs an action, tracking it in `pending`; errors go to `lastError` and reject. */
  async function act<T>(name: string, fn: () => Promise<T>): Promise<T> {
    if (!canAct()) {
      const e = new Error(online() ? "read-only: actions are disabled" : "not connected");
      fail(e);
      throw e;
    }
    pending.set([...pending(), name]);
    try {
      return await fn();
    } catch (e) {
      fail(e);
      throw e;
    } finally {
      pending.set(pending().filter((p) => p !== name));
    }
  }

  return {
    backend,
    // signals (read: call; screens should not set them directly)
    conn,
    machines,
    projects,
    session,
    currentProject,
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
    loading,
    // derived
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
      void connLoop();
      paneTimer = setInterval(paneTick, opt.paneTickMs);
    },
    /** Stops every loop (the connection stays as it is). */
    stop(): void {
      running = false;
      gen += 1;
      if (paneTimer !== undefined) clearTimeout(paneTimer);
      if (teamTimer !== undefined) clearTimeout(teamTimer);
      paneTimer = undefined;
      teamTimer = undefined;
    },
    refreshAll,
    refreshTeam,
    refreshMachines,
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
    clearError: () => lastError.set(null),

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
    async forget(machine: string): Promise<void> {
      await backend.forget(machine);
      await refreshMachines();
    },
    async connect(machine: string, project?: string | null): Promise<void> {
      lastError.set(null);
      currentProject.set(project ?? null);
      await backend.connect(machine, project ?? null);
    },
    disconnect(): void {
      backend.disconnect();
      recent = [];
      batch(() => {
        board.set(null);
        workspaces.set([]);
        tabs.set([]);
        panes.set([]);
        paneText.set({});
        unread.set([]);
      });
    },
    reconnect: () => backend.reconnect(),
    /** Scopes the board to `project` and reloads it. */
    async setProject(project: string | null): Promise<void> {
      backend.setProject(project);
      currentProject.set(project);
      if (online()) await refreshTeam().catch(fail);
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
    markSeen(pane: string): void {
      unread.set(unread().filter((id) => id !== pane));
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
    agentPrompt: (a: string, text: string, wait?: number) => act(`agentPrompt:${a}`, () => backend.agentPrompt(a, text, wait)),
    reviewApprove: (t: string, note?: string) => act(`reviewApprove:${t}`, () => backend.reviewApprove(t, note)),
    reviewReject: (t: string, reason: string) => act(`reviewReject:${t}`, () => backend.reviewReject(t, reason)),
    paneSend: (p: string, text: string, enter?: boolean) => act(`paneSend:${p}`, () => backend.paneSend(p, text, enter)),
    paneKeys: (p: string, keys: string[]) => act(`paneKeys:${p}`, () => backend.paneKeys(p, keys)),
    paneZoom: (p: string, m?: ZoomMode) => act(`paneZoom:${p}`, () => backend.paneZoom(p, m)),
    paneFocus: (p: string) => act(`paneFocus:${p}`, () => backend.paneFocus(p)),
    tabFocus: (t: string) => act(`tabFocus:${t}`, () => backend.tabFocus(t)),
    workspaceFocus: (w: string) => act(`workspaceFocus:${w}`, () => backend.workspaceFocus(w)),
    layoutApply: (tab: string, preset?: LayoutPreset, boardAt?: BoardPlacement) =>
      act(`layoutApply:${tab}`, () => backend.layoutApply(tab, preset, boardAt)),
  };
}

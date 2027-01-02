// The seam between the store and a host: the native core (`Jg` from
// jonggrang-native, over jg-bridge) or the in-memory mock (mock.ts).

import { Jg } from "jonggrang-native";
import { handled } from "./promise";
import type {
  AgentAddInput,
  AgentFeatures,
  AgentPromptOptions,
  HarnessList,
  HostLeaseRequest,
  HostPromptList,
  TranscriptPage,
  FileList,
  GateLog,
  FilesListOptions,
  GitBranches,
  GitDiff,
  GitDiffOptions,
  GitLog,
  GitStatus,
  Grant,
  GrepOptions,
  GrepResult,
  HostInfo,
  HostPing,
  OpenedShell,
  KeyNames,
  PendingConfirm,
  TaskLedger,
  LayoutInfo,
  MarkSeenInput,
  PairHandle,
  PairRequest,
  PairStep,
  PaneReadOptions,
  PaneStreamEvent,
  ReviewQueue,
  Board,
  BoardPlacement,
  ConnState,
  EventBatch,
  LayoutPreset,
  Machine,
  PairOffer,
  SavedSshMachine,
  MachineInstall,
  Pane,
  ProjectList,
  SessionList,
  Tab,
  TaskAddInput,
  TaskDetail,
  TaskSummary,
  Workspace,
  ZoomMode,
} from "./types";

/** Where `pane_split` puts the new shell (the host's default: right). */
export type SplitDirection = "right" | "down";

/** Everything the store asks of a host. Errors reject with a readable message. */
export interface Backend {
  readonly kind: "native" | "mock";

  // machines
  machines(): Promise<Machine[]>;
  inspectUri(uri: string): PairOffer;
  pair(ticket: string, code: string, name?: string): Promise<Machine>;
  pairUri(uri: string, name?: string): Promise<Machine>;
  pairLite(addr: string, hostId: string, code: string, name?: string): Promise<Machine>;
  forget(machine: string): Promise<void>;
  /** Saves an ssh machine (`user@host[:port]` or an alias) scoped to the remote candi
   * `session` (none: the host's default); nothing is dialled. Desktop only (rejects
   * `unsupported:` on iOS/Android). */
  addSshMachine(target: string, label?: string, session?: string): Promise<Machine>;
  /** Saves "This computer" (the local jonggrang). Desktop only. */
  addLocalMachine(label?: string): Promise<Machine>;
  /** jonggrang's own saved ssh machines on this computer, to suggest (rejects `unsupported:` on mobile). */
  savedSshMachines(): Promise<SavedSshMachine[]>;
  /** Installs or updates jonggrang on the ssh host `target` with the local jonggrang
   * (`jonggrang machine install`, 0.53). Rejects `[jonggrang_missing]` (no local jonggrang),
   * `[install_unsupported]` (local jonggrang before 0.53) or `[install_failed] …`. Optional: cores
   * without it offer no install action. */
  machineInstall?(target: string): Promise<MachineInstall>;
  /** Whether a local jonggrang was found. */
  localAvailable(): boolean;
  /** The local jonggrang binary's path, null when none was found (or on mobile). */
  localJonggrangPath(): string | null;
  renameMachine(machine: string, name: string): Promise<Machine>;
  /** Whether the core can scope an ssh/local machine to a remote session (the native one can; the mock is configurable). */
  canSetSession(): boolean;
  /** Sets the remote session of an ssh/local machine (null: the host's default); reconnects it
   * when connected. Refused for iroh/lite machines. */
  setMachineSession(machine: string, session: string | null): Promise<Machine>;
  /** Moves the live connection to an ssh/local machine into `session` for this connection only
   * (the app following the open project's session): nothing is saved, and the next connect dials
   * the saved session again. Only the user's own choice (setMachineSession) is saved. */
  followMachineSession(machine: string, session: string | null): Promise<Machine>;

  // connection
  connect(machine: string, project?: string | null): Promise<void>;
  disconnect(): void;
  reconnect(): void;
  setProject(project: string | null): void;
  connState(): ConnState;
  /** Resolves with the state once it differs from `last` (or after a timeout, unchanged). */
  nextConnState(last: ConnState, timeoutMs?: number): Promise<ConnState>;

  // snapshots
  projects(): Promise<ProjectList>;
  sessions(): Promise<SessionList>;
  teamStatus(): Promise<Board>;
  /** team_status of `project` (name or path) whatever the scope; optional (older cores lack it). */
  teamStatusOf?(project: string): Promise<Board>;
  tasks(status?: string): Promise<TaskSummary[]>;
  task(id: string): Promise<TaskDetail>;
  reviews(): Promise<TaskSummary[]>;
  workspaces(): Promise<Workspace[]>;
  tabs(workspace?: string): Promise<Tab[]>;
  panes(workspace?: string): Promise<Pane[]>;
  paneRead(pane: string, lines?: number, screen?: boolean): Promise<string>;
  diff(task?: string, maxBytes?: number): Promise<string>;
  filesRead(path: string, maxBytes?: number): Promise<string>;
  memorySearch(query?: string, path?: string, limit?: number): Promise<unknown>;
  memoryGet(id: string): Promise<unknown>;
  report(since?: string): Promise<unknown>;

  // actions (resolve with the host's reply)
  taskAdd(task: TaskAddInput): Promise<unknown>;
  taskCancel(task: string, reason: string, replacedBy?: string): Promise<unknown>;
  taskRetry(task: string): Promise<unknown>;
  agentAdd(agent: AgentAddInput): Promise<unknown>;
  agentStop(agent: string): Promise<unknown>;
  agentRestart(agent: string): Promise<unknown>;
  /** `how` (queue / answer) only on a 0.50 host (`agentFeatures().prompt_queue`). */
  agentPrompt(agent: string, text: string, wait?: number, how?: AgentPromptOptions): Promise<unknown>;
  reviewApprove(task: string, note?: string): Promise<unknown>;
  reviewReject(task: string, reason: string): Promise<unknown>;
  paneSend(pane: string, text: string, enter?: boolean): Promise<unknown>;
  paneKeys(pane: string, keys: string[]): Promise<unknown>;
  paneZoom(pane: string, mode?: ZoomMode): Promise<unknown>;
  paneFocus(pane: string): Promise<unknown>;
  /** `pane_split` (0.51): a new shell beside `pane` in `cwd` (`direction` right by default); the
   * reply names the new pane. A bare id means the pane in the open project's session. */
  paneSplit(pane: string, cwd?: string, direction?: SplitDirection, name?: string): Promise<unknown>;
  /** `tab_create`: a tab with one shell in `cwd`. No project or session argument: it lands in the
   * operator's own session (prefer paneSplit from a pane of the open project). */
  tabCreate(label?: string, cwd?: string, workspace?: string, focus?: boolean, name?: string): Promise<unknown>;
  /** `pane_close`. */
  paneClose(pane: string): Promise<unknown>;
  /** `pane_open_shell` (0.53): a shell this connection owns (typing, resize and close need no
   * candi confirm) in the scoped project's workspace, in `cwd` (relative to the project root).
   * Older hosts reject `unsupported:`. `name` (0.54, also on paneSplit / tabCreate) titles the new
   * pane in candi and pane_list; the bridge sends it only to a 0.54+ host. */
  paneOpenShell(cwd?: string, command?: string, tab?: string, name?: string): Promise<OpenedShell>;
  /** `pane_write` (0.53): `data` to the pane's pty as the terminal emits it (raw bytes). */
  paneWrite(pane: string, data: string): Promise<unknown>;
  /** `pane_resize` (0.53): sizes a pane this connection opened; any other is refused. */
  paneResize(pane: string, cols: number, rows: number): Promise<unknown>;
  /** The latency check: `ping` on a 0.53 host, a timed host_info before. */
  ping(): Promise<HostPing>;
  tabFocus(tab: string): Promise<unknown>;
  workspaceFocus(workspace: string): Promise<unknown>;
  layoutApply(tab: string, preset?: LayoutPreset, board?: BoardPlacement): Promise<unknown>;

  // 0.48 (hosts before 0.48 reject with a message starting `unsupported:`)
  /** The tools the host lists for this device. */
  toolNames(): Promise<string[]>;
  /** What the host granted at initialize; null from older hosts. */
  grant(): Grant | null;
  /** Watches a pane live: `onEvent` gets a snapshot, then data / resize, and one
   * last exit | lagged | end | error. Returns stop (no more events after it). */
  paneStream(pane: string, onEvent: (e: PaneStreamEvent) => void, scrollback?: number): () => void;
  paneReadAnsi(pane: string, options?: PaneReadOptions): Promise<string>;
  keyNames(): KeyNames;
  isValidKey(key: string): boolean;
  markSeen(input: MarkSeenInput): Promise<unknown>;
  layoutGet(tab: string): Promise<LayoutInfo>;
  splitResize(pane: string, ratio?: number, delta?: number): Promise<LayoutInfo>;
  tabRename(tab: string, label: string): Promise<unknown>;
  tabMove(tab: string, position: number): Promise<unknown>;
  filesList(options?: FilesListOptions): Promise<FileList>;
  grep(pattern: string, options?: GrepOptions): Promise<GrepResult>;
  gitStatus(): Promise<GitStatus>;
  gitLog(n?: number, offset?: number, path?: string): Promise<GitLog>;
  gitBranches(remotes?: boolean): Promise<GitBranches>;
  gitDiff(options?: GitDiffOptions): Promise<GitDiff>;
  gitStage(paths: string[]): Promise<unknown>;
  gitUnstage(paths: string[]): Promise<unknown>;
  gitCommit(message: string): Promise<unknown>;
  gitBranchSwitch(branch: string, create?: boolean): Promise<unknown>;
  reviewList(): Promise<ReviewQueue>;
  hostInfo(): Promise<HostInfo>;
  /** Host confirms pending now, including those from before connect (events_history). */
  pendingConfirms(): Promise<PendingConfirm[]>;
  /** Claim time, finish time and commit of recent tasks (events_history; API gap 40). */
  taskLedger(): Promise<TaskLedger[]>;
  /** `gate_log` (0.49): the end of a task's newest gate log. Rejects `no gate log for task …`
   * when its gate never ran here, `unsupported:` before 0.49. */
  gateLog(task: string, maxBytes?: number): Promise<GateLog>;
  sessionCreate(name: string): Promise<unknown>;
  sessionRename(session: string, name: string): Promise<unknown>;
  sessionKill(session: string, deleteState?: boolean): Promise<unknown>;
  /** Pairs, reporting each step; `cancel()` gives up. */
  pairWithProgress(how: PairRequest, onStep: (s: PairStep) => void): PairHandle;

  // 0.50 agent API (feature-detected: `agentFeatures()`; a 0.49 host rejects the calls)
  /** What the host offers of the 0.50 agent API (all false on 0.49). */
  agentFeatures(): Promise<AgentFeatures>;
  agentTranscript(agent: string, after?: string | null, limit?: number): Promise<TranscriptPage>;
  agentPromptList(agent?: string): Promise<HostPromptList>;
  agentPromptCancel(id: number): Promise<unknown>;
  agentPromptSendNow(id: number, interrupt?: boolean): Promise<unknown>;
  /** esc in the agent's pane; on a 0.49 host the native core falls back to pane_keys into `pane`. */
  agentInterrupt(agent: string, pane?: string): Promise<unknown>;
  harnessStatus(): Promise<HarnessList>;

  // 0.52 lease requests (tools lease_requests / lease_release / lease_keep; older hosts reject)
  /** The open lease requests, oldest first. */
  leaseRequests(): Promise<HostLeaseRequest[]>;
  /** Releases `task`'s leases that `glob` covers, for its holder (`commit`: commit its touched files first). */
  leaseRelease(task: string, glob: string, commit?: boolean): Promise<unknown>;
  /** Declines lease request `requestId`; the requester is told `reason`. */
  leaseKeep(requestId: number, reason: string): Promise<unknown>;

  // events
  /** One long-poll from `cursor` (null: from now); `kinds` are kind prefixes. */
  nextEvents(cursor: string | null, kinds: string[], timeoutSec?: number): Promise<EventBatch>;
}

const parse = <T>(text: string): T => JSON.parse(text) as T;
/** The patch in a `diff` reply. A real host answers JSON (`{"commit": "3fdd017", "diff": "diff --git …"}`);
 * plain patch text (older hosts, the mock) passes through unchanged. */
export function diffText(raw: string): string {
  if (!raw.trimStart().startsWith("{")) return raw;
  try {
    const o = JSON.parse(raw) as { diff?: unknown };
    return typeof o?.diff === "string" ? o.diff : raw;
  } catch {
    return raw;
  }
}
/** A tool reply: JSON when it parses, else the text (`(ok)`). */
const reply = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ENDS = new Set(["exit", "lagged", "end", "error"]);

/** The native calls a pane stream uses (injectable for tests). */
export interface PaneWatchApi {
  paneWatch(pane: string, scrollback: number | null): Promise<number>;
  paneNext(id: number, timeoutMs: number): Promise<string>;
  paneUnwatch(id: number): void;
}

/** The native pane stream: watch, then poll `paneNext` until a last event or stop.
 * The watch slot is released (`paneUnwatch`) exactly once on every exit path:
 * stop(), a last event (exit/lagged/end/error), a thrown poll, or stop() before
 * `paneWatch` resolved. */
export function nativePaneStream(
  pane: string,
  onEvent: (e: PaneStreamEvent) => void,
  scrollback?: number,
  jg: PaneWatchApi = Jg as unknown as PaneWatchApi,
): () => void {
  let stopped = false;
  let id: number | null = null;
  let released = false;
  const release = () => {
    if (id === null || released) return;
    released = true;
    try {
      jg.paneUnwatch(id);
    } catch {
      // The slot is gone already (connection closed): nothing to release.
    }
  };
  const emit = (e: PaneStreamEvent) => {
    if (!stopped) onEvent(e);
  };
  void (async () => {
    try {
      id = await jg.paneWatch(pane, opt(scrollback));
      while (!stopped) {
        const evs = parse<PaneStreamEvent[]>(await jg.paneNext(id, 25000));
        for (const e of evs) {
          if (stopped) break;
          emit(e);
          if (ENDS.has(e.type)) stopped = true;
        }
      }
    } catch (e) {
      emit({ type: "error", message: message(e) });
      stopped = true;
    } finally {
      release();
    }
  })();
  return () => {
    stopped = true;
    release();
  };
}

/** The native calls a pairing uses (injectable for tests). */
export interface PairApi {
  pairBegin(how: string): number;
  pairPoll(id: number, seen: number, timeoutMs: number): Promise<string>;
  pairCancel(id: number): void;
}

/** The native pairing: begin, then poll steps until done. See `PairHandle` for the contract. */
export function nativePair(how: PairRequest, onStep: (s: PairStep) => void, jg: PairApi = Jg as unknown as PairApi): PairHandle {
  let id: number | null = null;
  let cancelled = false;
  const done = (async () => {
    id = jg.pairBegin(JSON.stringify(how));
    if (cancelled) jg.pairCancel(id);
    let seen = 0;
    for (;;) {
      const r = parse<{ steps: PairStep[]; done: boolean; machine?: Machine; error?: string; cancelled: boolean }>(
        await jg.pairPoll(id, seen, 25000),
      );
      seen += r.steps.length;
      if (!cancelled) for (const s of r.steps) onStep(s);
      if (r.done) {
        if (r.machine && !cancelled) return r.machine;
        throw new Error(r.cancelled || cancelled ? "cancelled" : (r.error ?? "pairing failed"));
      }
    }
  })();
  return {
    done: handled(done),
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (id !== null) jg.pairCancel(id);
    },
  };
}
const opt = <T>(v: T | undefined): T | null => (v === undefined ? null : v);

/** The real backend: the native `Jg` module. */
export function nativeBackend(): Backend {
  return {
    kind: "native",
    machines: async () => parse<Machine[]>(await Jg.machines()),
    inspectUri: (uri) => parse<PairOffer>(Jg.inspectUri(uri)),
    pair: async (t, c, n) => parse<Machine>(await Jg.pair(t, c, opt(n))),
    pairUri: async (u, n) => parse<Machine>(await Jg.pairUri(u, opt(n))),
    pairLite: async (a, h, c, n) => parse<Machine>(await Jg.pairLite(a, h, c, opt(n))),
    forget: async (m) => {
      await Jg.forget(m);
    },
    addSshMachine: async (t, l, s) => parse<Machine>(await Jg.addSshMachine(t, opt(l), opt(s))),
    addLocalMachine: async (l) => parse<Machine>(await Jg.addLocalMachine(opt(l))),
    savedSshMachines: async () => parse<SavedSshMachine[]>(await Jg.savedSshMachines()),
    machineInstall: async (t) => parse<MachineInstall>(await Jg.machineInstall(t)),
    localAvailable: () => {
      try {
        return Jg.localAvailable();
      } catch {
        return false;
      }
    },
    localJonggrangPath: () => {
      try {
        return Jg.localJonggrangPath() ?? null;
      } catch {
        return null;
      }
    },
    renameMachine: async (m, n) => parse<Machine>(await Jg.renameMachine(m, n)),
    canSetSession: () => true,
    setMachineSession: async (m, s) => parse<Machine>(await Jg.setMachineSession(m, s)),
    followMachineSession: async (m, s) => parse<Machine>(await Jg.followMachineSession(m, s)),

    connect: (m, p) => Jg.connect(m, opt(p ?? undefined)),
    disconnect: () => Jg.disconnect(),
    reconnect: () => Jg.reconnect(),
    setProject: (p) => Jg.setProject(p),
    connState: () => parse<ConnState>(Jg.connState()),
    nextConnState: async (last, ms) => parse<ConnState>(await Jg.nextConnState(JSON.stringify(last), opt(ms))),

    projects: async () => parse<ProjectList>(await Jg.projects()),
    sessions: async () => parse<SessionList>(await Jg.sessions()),
    teamStatus: async () => parse<Board>(await Jg.teamStatus()),
    teamStatusOf: async (p) => parse<Board>(await Jg.teamStatusOf(p)),
    tasks: async (s) => parse<TaskSummary[]>(await Jg.tasks(opt(s))),
    task: async (id) => parse<TaskDetail>(await Jg.task(id)),
    reviews: async () => parse<TaskSummary[]>(await Jg.reviews()),
    workspaces: async () => parse<{ workspaces: Workspace[] }>(await Jg.workspaces()).workspaces,
    tabs: async (w) => parse<{ tabs: Tab[] }>(await Jg.tabs(opt(w))).tabs,
    panes: async (w) => parse<{ panes: Pane[] }>(await Jg.panes(opt(w))).panes,
    paneRead: (p, l, s) => Jg.paneRead(p, opt(l), opt(s)),
    diff: async (t, n) => diffText(await Jg.diff(opt(t), opt(n))),
    filesRead: (p, n) => Jg.filesRead(p, opt(n)),
    memorySearch: async (q, p, l) => parse(await Jg.memorySearch(opt(q), opt(p), opt(l))),
    memoryGet: async (id) => parse(await Jg.memoryGet(id)),
    report: async (s) => parse(await Jg.report(opt(s))),

    taskAdd: async (t) => parse(await Jg.taskAdd(JSON.stringify(t))),
    taskCancel: async (t, r, by) => parse(await Jg.taskCancel(t, r, opt(by))),
    taskRetry: async (t) => parse(await Jg.taskRetry(t)),
    agentAdd: async (a) => parse(await Jg.agentAdd(JSON.stringify(a))),
    agentStop: async (a) => parse(await Jg.agentStop(a)),
    agentRestart: async (a) => parse(await Jg.agentRestart(a)),
    agentPrompt: async (a, t, w, how) => reply(await Jg.agentPrompt(a, t, opt(w), opt(how?.queue), opt(how?.answer))),
    reviewApprove: async (t, n) => parse(await Jg.reviewApprove(t, opt(n))),
    reviewReject: async (t, r) => parse(await Jg.reviewReject(t, r)),
    paneSend: async (p, t, e) => parse(await Jg.paneSend(p, t, opt(e))),
    paneKeys: async (p, k) => parse(await Jg.paneKeys(p, k)),
    paneZoom: async (p, m) => parse(await Jg.paneZoom(p, opt(m))),
    paneFocus: async (p) => parse(await Jg.paneFocus(p)),
    paneSplit: async (p, c, d, n) => parse(await Jg.paneSplit(p, opt(c), opt(d), opt(n))),
    tabCreate: async (l, c, w, f, n) => parse(await Jg.tabCreate(opt(l), opt(c), opt(w), opt(f), opt(n))),
    paneClose: async (p) => reply(await Jg.paneClose(p)),
    paneOpenShell: async (c, cmd, t, n) => parse<OpenedShell>(await Jg.paneOpenShell(opt(c), opt(cmd), opt(t), opt(n))),
    paneWrite: async (p, d) => reply(await Jg.paneWrite(p, d)),
    paneResize: async (p, c, r) => reply(await Jg.paneResize(p, c, r)),
    ping: async () => parse<HostPing>(await Jg.ping()),
    tabFocus: async (t) => parse(await Jg.tabFocus(t)),
    workspaceFocus: async (w) => parse(await Jg.workspaceFocus(w)),
    layoutApply: async (t, p, b) => parse(await Jg.layoutApply(t, opt(p), opt(b))),

    toolNames: async () => parse<string[]>(await Jg.toolNames()),
    grant: () => parse<Grant | null>(Jg.grant()),
    paneStream: nativePaneStream,
    paneReadAnsi: (p, o = {}) => Jg.paneReadAnsi(p, opt(o.lines), opt(o.offset), opt(o.screen), opt(o.ansi)),
    keyNames: () => parse<KeyNames>(Jg.keyNames()),
    isValidKey: (k) => Jg.isValidKey(k),
    markSeen: async (i) => reply(await Jg.markSeen(opt(i.pane), opt(i.workspace), opt(i.all), opt(i.notifications))),
    layoutGet: async (t) => parse<LayoutInfo>(await Jg.layoutGet(t)),
    splitResize: async (p, r, d) => parse<LayoutInfo>(await Jg.splitResize(p, opt(r), opt(d))),
    tabRename: async (t, l) => reply(await Jg.tabRename(t, l)),
    tabMove: async (t, n) => reply(await Jg.tabMove(t, n)),
    filesList: async (o = {}) =>
      parse<FileList>(await Jg.filesList(opt(o.path), opt(o.depth), opt(o.offset), opt(o.limit), opt(o.includeHidden))),
    grep: async (pat, o = {}) => parse<GrepResult>(await Jg.grep(pat, opt(o.path), opt(o.fixed), opt(o.ignoreCase), opt(o.max))),
    gitStatus: async () => parse<GitStatus>(await Jg.gitStatus()),
    gitLog: async (n, off, p) => parse<GitLog>(await Jg.gitLog(opt(n), opt(off), opt(p))),
    gitBranches: async (r) => parse<GitBranches>(await Jg.gitBranches(opt(r))),
    gitDiff: async (o = {}) => parse<GitDiff>(await Jg.gitDiff(opt(o.against), opt(o.path), opt(o.offset), opt(o.maxBytes))),
    gitStage: async (p) => reply(await Jg.gitStage(p)),
    gitUnstage: async (p) => reply(await Jg.gitUnstage(p)),
    gitCommit: async (m) => reply(await Jg.gitCommit(m)),
    gitBranchSwitch: async (b, c) => reply(await Jg.gitBranchSwitch(b, opt(c))),
    reviewList: async () => parse<ReviewQueue>(await Jg.reviewList()),
    hostInfo: async () => parse<HostInfo>(await Jg.hostInfo()),
    pendingConfirms: async () => parse<PendingConfirm[]>(await Jg.pendingConfirms()),
    taskLedger: async () => parse<TaskLedger[]>(await Jg.taskLedger()),
    gateLog: async (t, n) => parse<GateLog>(await Jg.gateLog(t, opt(n))),
    sessionCreate: async (n) => reply(await Jg.sessionCreate(n)),
    sessionRename: async (s, n) => reply(await Jg.sessionRename(s, n)),
    sessionKill: async (s, d) => reply(await Jg.sessionKill(s, opt(d))),
    pairWithProgress: nativePair,

    agentFeatures: async () => parse<AgentFeatures>(await Jg.agentFeatures()),
    agentTranscript: async (a, after, l) => parse<TranscriptPage>(await Jg.agentTranscript(a, after ?? null, opt(l))),
    agentPromptList: async (a) => parse<HostPromptList>(await Jg.agentPromptList(opt(a))),
    agentPromptCancel: async (id) => reply(await Jg.agentPromptCancel(id)),
    agentPromptSendNow: async (id, i) => reply(await Jg.agentPromptSendNow(id, opt(i))),
    agentInterrupt: async (a, p) => reply(await Jg.agentInterrupt(a, opt(p))),
    harnessStatus: async () => parse<HarnessList>(await Jg.harnessStatus()),
    leaseRequests: async () => parse<{ requests?: HostLeaseRequest[] }>(await Jg.leaseRequests()).requests ?? [],
    leaseRelease: async (t, g, c) => reply(await Jg.leaseRelease(t, g, opt(c))),
    leaseKeep: async (id, r) => reply(await Jg.leaseKeep(id, r)),

    nextEvents: async (c, k, t) => parse<EventBatch>(await Jg.nextEvents(c, k, opt(t))),
  };
}

/** True when the app should run offline on the mock backend (`JG_MOCK=1`). */
export function mockRequested(): boolean {
  try {
    return Jg.mockMode();
  } catch {
    return false;
  }
}

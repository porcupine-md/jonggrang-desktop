// The seam between the store and a host: the native core (`Jg` from
// jonggrang-native, over jg-bridge) or the in-memory mock (mock.ts).

import { Jg } from "jonggrang-native";
import type {
  AgentAddInput,
  Board,
  BoardPlacement,
  ConnState,
  EventBatch,
  LayoutPreset,
  Machine,
  PairOffer,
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
  agentPrompt(agent: string, text: string, wait?: number): Promise<unknown>;
  reviewApprove(task: string, note?: string): Promise<unknown>;
  reviewReject(task: string, reason: string): Promise<unknown>;
  paneSend(pane: string, text: string, enter?: boolean): Promise<unknown>;
  paneKeys(pane: string, keys: string[]): Promise<unknown>;
  paneZoom(pane: string, mode?: ZoomMode): Promise<unknown>;
  paneFocus(pane: string): Promise<unknown>;
  tabFocus(tab: string): Promise<unknown>;
  workspaceFocus(workspace: string): Promise<unknown>;
  layoutApply(tab: string, preset?: LayoutPreset, board?: BoardPlacement): Promise<unknown>;

  // events
  /** One long-poll from `cursor` (null: from now); `kinds` are kind prefixes. */
  nextEvents(cursor: string | null, kinds: string[], timeoutSec?: number): Promise<EventBatch>;
}

const parse = <T>(text: string): T => JSON.parse(text) as T;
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

    connect: (m, p) => Jg.connect(m, opt(p ?? undefined)),
    disconnect: () => Jg.disconnect(),
    reconnect: () => Jg.reconnect(),
    setProject: (p) => Jg.setProject(p),
    connState: () => parse<ConnState>(Jg.connState()),
    nextConnState: async (last, ms) => parse<ConnState>(await Jg.nextConnState(JSON.stringify(last), opt(ms))),

    projects: async () => parse<ProjectList>(await Jg.projects()),
    sessions: async () => parse<SessionList>(await Jg.sessions()),
    teamStatus: async () => parse<Board>(await Jg.teamStatus()),
    tasks: async (s) => parse<TaskSummary[]>(await Jg.tasks(opt(s))),
    task: async (id) => parse<TaskDetail>(await Jg.task(id)),
    reviews: async () => parse<TaskSummary[]>(await Jg.reviews()),
    workspaces: async () => parse<{ workspaces: Workspace[] }>(await Jg.workspaces()).workspaces,
    tabs: async (w) => parse<{ tabs: Tab[] }>(await Jg.tabs(opt(w))).tabs,
    panes: async (w) => parse<{ panes: Pane[] }>(await Jg.panes(opt(w))).panes,
    paneRead: (p, l, s) => Jg.paneRead(p, opt(l), opt(s)),
    diff: (t, n) => Jg.diff(opt(t), opt(n)),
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
    agentPrompt: async (a, t, w) => parse(await Jg.agentPrompt(a, t, opt(w))),
    reviewApprove: async (t, n) => parse(await Jg.reviewApprove(t, opt(n))),
    reviewReject: async (t, r) => parse(await Jg.reviewReject(t, r)),
    paneSend: async (p, t, e) => parse(await Jg.paneSend(p, t, opt(e))),
    paneKeys: async (p, k) => parse(await Jg.paneKeys(p, k)),
    paneZoom: async (p, m) => parse(await Jg.paneZoom(p, opt(m))),
    paneFocus: async (p) => parse(await Jg.paneFocus(p)),
    tabFocus: async (t) => parse(await Jg.tabFocus(t)),
    workspaceFocus: async (w) => parse(await Jg.workspaceFocus(w)),
    layoutApply: async (t, p, b) => parse(await Jg.layoutApply(t, opt(p), opt(b))),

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

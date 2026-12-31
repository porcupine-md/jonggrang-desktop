// An in-memory host for tests and offline runs. Tests use `new MockBackend()`
// over `mockData()`: one machine, one project with a small team, two
// workspaces. The app under `JG_MOCK=1` uses `MockBackend.demo()`: the richer
// host in mock-data/ (two machines, two projects, six agents in every status,
// long scrollback that grows on a timer). Actions change the data and emit
// the events a real host would. Tests drive it with `emit`, `setPaneText`
// and `setConn`.

import type { Backend } from "./backend";
import type {
  Agent,
  Board,
  ConnState,
  EventBatch,
  JgEvent,
  Machine,
  Pane,
  ProjectList,
  Tab,
  TaskDetail,
  TaskSummary,
  Workspace,
} from "./types";
import { demoData, type MockExtras } from "./mock-data/demo";
import { runLive } from "./mock-data/live";

/** Pane scrollback the mock keeps (older lines are dropped). */
const MAX_PANE_LINES = 3000;

/** The last `n` lines of `text` (a trailing newline does not count as a line). */
function tail(text: string, n: number): string {
  const parts = text.split("\n");
  const end = text.endsWith("\n") ? n + 1 : n;
  return parts.length > end ? parts.slice(-end).join("\n") : text;
}

// JSON.stringify(undefined) is undefined, which JSON.parse rejects: void calls
// (forget, ...) return undefined and must pass through untouched.
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** Data the mock starts with. */
export interface MockData {
  machines: Machine[];
  projects: ProjectList;
  board: Board;
  tasks: Record<string, TaskDetail>;
  workspaces: Workspace[];
  tabs: Tab[];
  panes: Pane[];
  paneText: Record<string, string>;
  /** Demo-only state (memory, diffs, files, report, prompts, other projects). */
  extras?: MockExtras;
}

export { demoData, type MockExtras };

export function mockData(): MockData {
  const tasks: TaskDetail[] = [
    { id: "login-form", title: "Login form", status: "running", assignee: "worker-1", goal: "Build the login form." },
    { id: "api-auth", title: "Auth API", status: "approval", assignee: "worker-2", goal: "Token endpoint." },
    { id: "docs", title: "Write docs", status: "queued", deps: ["api-auth"] },
  ];
  const agents: Agent[] = [
    { id: "a1", name: "lead", role: "lead", kind: "claude", status: "idle", context_used: 0.2 },
    { id: "a2", name: "worker-1", role: "worker", kind: "claude", status: "working", context_used: 0.45 },
    { id: "a3", name: "worker-2", role: "worker", kind: "pi", status: "idle", context_used: 0.1 },
  ];
  return {
    machines: [
      {
        name: "devbox",
        id: "b7f3c2a1d4e5",
        ticket: "jgt1mock",
        mode: "full",
        added: 1767139200,
        transport: "iroh",
        store: "jonggrang",
        lite_fallback: [],
      },
    ],
    projects: {
      session: "main",
      projects: [{ name: "app", path: "/home/me/code/app", running: true, workspace: "w1", session: "main" }],
    },
    board: {
      project: "/home/me/code/app",
      tasks: tasks.map(({ id, title, status, assignee, deps }) => ({ id, title, status, assignee, deps })),
      agents,
      leases: [{ glob: "src/login/**", holder: "worker-1", task: "login-form" }],
      approvals: [],
    },
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
    workspaces: [
      { id: "w1", number: 1, label: "app", focused: true, tabs: 1, panes: 3, project: "app" },
      { id: "w2", number: 2, label: "scratch", focused: false, tabs: 1, panes: 1, project: null },
    ],
    tabs: [
      { id: "w1:t1", workspace: "w1", label: "team", focused: true, panes: 3 },
      { id: "w2:t1", workspace: "w2", label: "shell", focused: true, panes: 1 },
    ],
    panes: [
      {
        id: "w1:p1",
        workspace: "w1",
        tab: "w1:t1",
        title: "lead",
        focused: true,
        kind: "agent",
        project: "app",
        agent: { name: "lead", role: "lead", status: "idle", project: "app" },
      },
      {
        id: "w1:p2",
        workspace: "w1",
        tab: "w1:t1",
        title: "worker-1",
        focused: false,
        kind: "agent",
        project: "app",
        agent: { name: "worker-1", role: "worker", status: "working", project: "app" },
      },
      {
        id: "w1:p3",
        workspace: "w1",
        tab: "w1:t1",
        title: "worker-2",
        focused: false,
        kind: "agent",
        project: "app",
        agent: { name: "worker-2", role: "worker", status: "idle", project: "app" },
      },
      { id: "w2:p1", workspace: "w2", tab: "w2:t1", title: "zsh", focused: true, kind: "shell", project: null },
    ],
    paneText: {
      "w1:p1": "lead: waiting for tasks\n",
      "w1:p2": "worker-1: building the login form\n",
      "w1:p3": "worker-2: idle\n",
      "w2:p1": "$ ",
    },
  };
}

type Waiter = () => void;

/** The mock backend. Also exposes test controls. */
export class MockBackend implements Backend {
  readonly kind = "mock" as const;
  data: MockData;
  /** Every call, `[method, args]`, oldest first. */
  calls: [string, unknown[]][] = [];
  /** Delay of every call, in ms (0: next microtask). */
  latency = 0;
  /** Calls that fail: method name → error message. */
  failures: Record<string, string> = {};

  private state: ConnState = { state: "idle", machine: null, project: null };
  private stateWaiters: Waiter[] = [];
  private seq = 0;
  private log: JgEvent[] = [];
  private eventWaiters: Waiter[] = [];
  private resetNext = false;
  private stopLive: (() => void) | null = null;

  constructor(data: MockData = mockData()) {
    this.data = data;
  }

  /** The demo host (`JG_MOCK=1`): demo data plus the live clock. */
  static demo(tickMs = 1500): MockBackend {
    const m = new MockBackend(demoData());
    m.startLive(tickMs);
    return m;
  }

  /** Starts the live clock (panes grow, statuses change); idempotent. */
  startLive(tickMs = 1500): void {
    if (!this.stopLive) this.stopLive = runLive(this, tickMs);
  }

  stopLiveClock(): void {
    this.stopLive?.();
    this.stopLive = null;
  }

  // --- test controls ---

  /** Emits events to pollers (as the host would). */
  emit(...events: JgEvent[]): void {
    this.log.push(...events);
    this.wake("events");
  }

  /** Makes the next poll answer `reset: true` (events were missed). */
  reset(): void {
    this.resetNext = true;
    this.wake("events");
  }

  setPaneText(pane: string, text: string): void {
    this.data.paneText[pane] = text;
  }

  /** Appends output to a pane (keeps the last MAX_PANE_LINES lines). */
  appendPane(pane: string, text: string): void {
    const next = (this.data.paneText[pane] ?? "") + text;
    this.data.paneText[pane] = tail(next, MAX_PANE_LINES);
  }

  /**
   * Sets an agent's status by pane id or agent name, on its pane and its board
   * entry, and emits `agent_status` (as candi would). Unknown agents are ignored.
   */
  setAgentStatus(paneOrAgent: string, status: string, from?: string): void {
    const pane = this.data.panes.find((p) => p.id === paneOrAgent || p.agent?.name === paneOrAgent);
    const name = pane?.agent?.name ?? paneOrAgent;
    const a = this.data.board.agents.find((x) => x.name === name || x.id === name);
    const prev = pane?.agent?.status ?? a?.status ?? null;
    if (pane?.agent) pane.agent.status = status;
    if (a) a.status = status;
    if (pane) {
      this.emit({ type: "agent_status", pane: pane.id, tab: pane.tab, workspace: pane.workspace, project: pane.project, status, from: from ?? prev });
    }
  }

  /** Sets a task's status and emits the ledger event (`family.action`). */
  setTaskStatus(id: string, status: string, family: "task" | "review" = "task", action: string = status): void {
    this.setTask(id, { status });
    this.ledger(family, action, id, this.data.tasks[id]?.assignee ?? undefined);
  }

  setConn(patch: Partial<ConnState>): void {
    this.state = { ...this.state, ...patch };
    this.wake("state");
  }

  callsOf(method: string): unknown[][] {
    return this.calls.filter(([m]) => m === method).map(([, a]) => a);
  }

  private wake(which: "events" | "state"): void {
    const list = which === "events" ? this.eventWaiters : this.stateWaiters;
    const all = list.splice(0);
    for (const w of all) w();
  }

  private async call<T>(method: string, args: unknown[], fn: () => T): Promise<T> {
    this.calls.push([method, args]);
    await new Promise<void>((r) => (this.latency > 0 ? setTimeout(r, this.latency) : r()));
    const fail = this.failures[method];
    if (fail) throw new Error(fail);
    return clone(fn());
  }

  private online(): void {
    if (this.state.state !== "online") throw new Error("not connected");
  }

  /** Emits a ledger event, as the host does on every board change. */
  ledger(family: "task" | "review" | "agent" | "lease", action: string, task?: string, agent?: string): void {
    this.seq += 1;
    this.emit({ type: "ledger", family, action, kind: `${family}.${action}`, seq: this.seq, task, agent, project: this.state.project ?? "app" });
  }

  /** Demo: shows another project's board (boards are kept per project in extras). */
  private selectProject(project: string | null | undefined): void {
    const boards = this.data.extras?.boards;
    if (!boards || !project || !boards[project]) return;
    const current = this.data.projects.projects.find((p) => p.path === this.data.board.project)?.name;
    if (!current || current === project) return;
    boards[current] = { board: this.data.board, tasks: this.data.tasks };
    this.data.board = boards[project].board;
    this.data.tasks = boards[project].tasks;
    delete boards[project];
  }

  /** Demo: answers a pending permission prompt in `pane` with y (true) or n/esc (false). */
  private answerPrompt(pane: string, yes: boolean): void {
    const p = this.data.extras?.prompts[pane];
    if (!p) return;
    delete this.data.extras!.prompts[pane];
    this.appendPane(pane, yes ? p.yes : p.no);
    this.setAgentStatus(pane, p.after ?? "working");
  }

  /** Demo: a y/n/esc answer in keys or sent text. */
  private promptAnswer(input: string): boolean | null {
    const k = input.trim().toLowerCase();
    if (k === "y" || k === "yes" || k === "1" || k === "enter") return true;
    if (k === "n" || k === "no" || k === "esc" || k === "escape" || k === "3") return false;
    return null;
  }

  private setTask(id: string, patch: Partial<TaskSummary>): void {
    const t = this.data.tasks[id];
    if (!t) throw new Error(`no task ${id}`);
    Object.assign(t, patch);
    const s = this.data.board.tasks.find((x) => x.id === id);
    if (s) Object.assign(s, patch);
  }

  // --- machines ---

  machines() {
    return this.call("machines", [], () => this.data.machines);
  }
  inspectUri(uri: string) {
    if (!uri.startsWith("jonggrang://pair")) throw new Error("not a jonggrang://pair URI");
    return { name: "devbox", host_id: "b7f3c2a1d4e5", transport: "iroh" as const, addrs: [], mode: null, expires: null, expired: false };
  }
  private addMachine(name: string | undefined, transport: string): Machine {
    const m: Machine = {
      name: name || `host-${this.data.machines.length + 1}`,
      id: `mock${this.data.machines.length + 1}`,
      ticket: "jgt1mock",
      mode: "full",
      added: 1767139200,
      transport,
      store: transport === "lite" ? "app" : "jonggrang",
      lite_fallback: [],
    };
    this.data.machines.push(m);
    return m;
  }
  pair(ticket: string, code: string, name?: string) {
    return this.call("pair", [ticket, code, name], () => {
      if (code === "bad") throw new Error("pairing refused: wrong code");
      return this.addMachine(name, "iroh");
    });
  }
  pairUri(uri: string, name?: string) {
    return this.call("pairUri", [uri, name], () => this.addMachine(name ?? this.inspectUri(uri).name ?? undefined, "iroh"));
  }
  pairLite(addr: string, hostId: string, code: string, name?: string) {
    return this.call("pairLite", [addr, hostId, code, name], () => this.addMachine(name, "lite"));
  }
  forget(machine: string) {
    return this.call("forget", [machine], () => {
      this.data.machines = this.data.machines.filter((m) => m.name !== machine && m.id !== machine);
      if (this.state.machine === machine) this.disconnect();
    });
  }

  // --- connection ---

  async connect(machine: string, project?: string | null) {
    this.calls.push(["connect", [machine, project]]);
    if (!this.data.machines.some((m) => m.name === machine || m.id === machine)) {
      throw new Error(`no machine ${machine}`);
    }
    this.selectProject(project);
    this.setConn({ state: "connecting", attempt: 1, machine, project: project ?? null });
    setTimeout(() => {
      if (this.state.machine === machine && this.state.state === "connecting") {
        this.setConn({ state: "online", transport: "mock", mode: "full", attempt: undefined });
      }
    }, 0);
  }
  disconnect() {
    this.calls.push(["disconnect", []]);
    this.state = { state: "idle", machine: null, project: this.state.project };
    this.wake("state");
    this.wake("events");
  }
  reconnect() {
    this.calls.push(["reconnect", []]);
    if (this.state.machine) void this.connect(this.state.machine, this.state.project);
  }
  setProject(project: string | null) {
    this.calls.push(["setProject", [project]]);
    this.selectProject(project);
    this.state = { ...this.state, project };
  }
  connState() {
    return clone(this.state);
  }
  nextConnState(last: ConnState, timeoutMs = 30000) {
    return new Promise<ConnState>((resolve) => {
      if (JSON.stringify(this.state) !== JSON.stringify(last)) return resolve(this.connState());
      const t = setTimeout(done, timeoutMs);
      const self = this;
      function done() {
        clearTimeout(t);
        const i = self.stateWaiters.indexOf(done);
        if (i >= 0) self.stateWaiters.splice(i, 1);
        resolve(self.connState());
      }
      this.stateWaiters.push(done);
    });
  }

  // --- snapshots ---

  projects() {
    return this.call("projects", [], () => (this.online(), this.data.projects));
  }
  sessions() {
    return this.call("sessions", [], () => (this.online(), { scope: "main", sessions: [{ name: "main", running: true, default: true }] }));
  }
  teamStatus() {
    return this.call("teamStatus", [], () => (this.online(), this.data.board));
  }
  tasks(status?: string) {
    return this.call("tasks", [status], () => this.data.board.tasks.filter((t) => !status || t.status === status));
  }
  task(id: string) {
    return this.call("task", [id], () => {
      const t = this.data.tasks[id];
      if (!t) throw new Error(`no task ${id}`);
      return t;
    });
  }
  reviews() {
    return this.call("reviews", [], () => this.data.board.tasks.filter((t) => t.status === "approval"));
  }
  workspaces() {
    return this.call("workspaces", [], () => (this.online(), this.data.workspaces));
  }
  tabs(workspace?: string) {
    return this.call("tabs", [workspace], () => this.data.tabs.filter((t) => !workspace || t.workspace === workspace));
  }
  panes(workspace?: string) {
    return this.call("panes", [workspace], () => this.data.panes.filter((p) => !workspace || p.workspace === workspace));
  }
  paneRead(pane: string, lines?: number, screen?: boolean) {
    return this.call("paneRead", [pane, lines, screen], () => {
      const t = this.data.paneText[pane];
      if (t === undefined) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      return lines && lines > 0 ? tail(t, lines) : t;
    });
  }
  diff(task?: string, maxBytes?: number) {
    return this.call("diff", [task, maxBytes], () => {
      const x = this.data.extras;
      if (x) return x.diffs[task ?? ""] ?? "";
      return `diff --git a/src/login.tsx b/src/login.tsx\n+// ${task ?? "working tree"}\n`;
    });
  }
  filesRead(path: string, maxBytes?: number) {
    return this.call("filesRead", [path, maxBytes], () => {
      const x = this.data.extras;
      if (!x) return `// ${path}\n`;
      const f = x.files[path];
      if (f === undefined) throw new Error(`${path}: no such file`);
      return f;
    });
  }
  memorySearch(query?: string, path?: string, limit?: number) {
    return this.call("memorySearch", [query, path, limit], () => {
      const x = this.data.extras;
      if (!x) return [] as unknown;
      const q = (query ?? "").toLowerCase();
      const prefix = (path ?? "").replace(/\*.*$/, "");
      const hits = (x.memory as { title: string; body: string; about: string[] }[]).filter(
        (n) =>
          (!q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)) &&
          (!path || n.about.some((a) => a.startsWith(prefix) || prefix.startsWith(a.replace(/\*.*$/, "")))),
      );
      return hits.slice(0, limit ?? 10) as unknown;
    });
  }
  memoryGet(id: string) {
    return this.call("memoryGet", [id], () => {
      const x = this.data.extras;
      if (!x) return { id } as unknown;
      const n = (x.memory as { id: string }[]).find((m) => m.id === id);
      if (!n) throw new Error(`no memory node ${id}`);
      return n as unknown;
    });
  }
  report(since?: string) {
    return this.call("report", [since], () => this.data.extras?.report ?? ({ tasks: [], agents: [], totals: {} } as unknown));
  }

  // --- actions ---

  taskAdd(task: { title: string; id?: string; goal?: string; deps?: string[] }) {
    return this.call("taskAdd", [task], () => {
      const id = task.id ?? `t${Object.keys(this.data.tasks).length + 1}`;
      const t: TaskDetail = { id, title: task.title, goal: task.goal, status: "queued", deps: task.deps };
      this.data.tasks[id] = t;
      this.data.board.tasks.push({ id, title: t.title, status: "queued", deps: task.deps });
      this.ledger("task", "added", id);
      return id as unknown;
    });
  }
  taskCancel(task: string, reason: string, replacedBy?: string) {
    return this.call("taskCancel", [task, reason, replacedBy], () => {
      this.setTask(task, { status: "cancelled" });
      this.ledger("task", "cancelled", task);
      return "(ok)" as unknown;
    });
  }
  taskRetry(task: string) {
    return this.call("taskRetry", [task], () => {
      this.setTask(task, { status: "queued" });
      this.ledger("task", "retried", task);
      return "(ok)" as unknown;
    });
  }
  agentAdd(agent: { name?: string; role?: string; harness?: string }) {
    return this.call("agentAdd", [agent], () => {
      const n = this.data.board.agents.length + 1;
      const a: Agent = { id: `a${n}`, name: agent.name ?? `worker-${n}`, role: agent.role ?? "worker", kind: agent.harness ?? "claude", status: "idle", context_used: 0 };
      this.data.board.agents.push(a);
      this.ledger("agent", "start", undefined, a.name);
      return { agent: a.id } as unknown;
    });
  }
  private agentStatus(agent: string, status: string, action: string) {
    const a = this.data.board.agents.find((x) => x.name === agent || x.id === agent);
    if (!a) throw new Error(`no agent ${agent}`);
    if (this.data.extras) this.setAgentStatus(a.name, status === "stopped" ? "idle" : status);
    a.status = status;
    this.ledger("agent", action, undefined, a.name);
    return "(ok)" as unknown;
  }
  agentStop(agent: string) {
    return this.call("agentStop", [agent], () => this.agentStatus(agent, "stopped", "stop"));
  }
  agentRestart(agent: string) {
    return this.call("agentRestart", [agent], () => this.agentStatus(agent, "idle", "restart"));
  }
  agentPrompt(agent: string, text: string, wait?: number) {
    return this.call("agentPrompt", [agent, text, wait], () => {
      const pane = this.data.extras && this.data.panes.find((p) => p.agent?.name === agent);
      if (pane) {
        this.appendPane(pane.id, `> ${text}\n\n⏺ On it.\n\n✻ Working… (1s · ↑ 120 tokens · esc to interrupt)\n`);
        if (pane.agent?.status !== "working") this.setAgentStatus(pane.id, "working");
      }
      return "(sent)" as unknown;
    });
  }
  reviewApprove(task: string, note?: string) {
    return this.call("reviewApprove", [task, note], () => {
      this.setTask(task, { status: "done" });
      this.ledger("review", "approved", task);
      return "(ok)" as unknown;
    });
  }
  reviewReject(task: string, reason: string) {
    return this.call("reviewReject", [task, reason], () => {
      this.setTask(task, { status: "queued" });
      this.ledger("review", "rejected", task);
      return "(ok)" as unknown;
    });
  }
  paneSend(pane: string, text: string, enter?: boolean) {
    return this.call("paneSend", [pane, text, enter], () => {
      const answer = this.data.extras?.prompts[pane] ? this.promptAnswer(text) : null;
      if (answer !== null) this.answerPrompt(pane, answer);
      else this.appendPane(pane, text + (enter ? "\n" : ""));
      return "(ok)" as unknown;
    });
  }
  paneKeys(pane: string, keys: string[]) {
    return this.call("paneKeys", [pane, keys], () => {
      if (this.data.extras?.prompts[pane] && keys.length > 0) {
        const answer = this.promptAnswer(keys[0]);
        if (answer !== null) this.answerPrompt(pane, answer);
      }
      return "(ok)" as unknown;
    });
  }
  paneZoom(pane: string, mode?: string) {
    return this.call("paneZoom", [pane, mode], () => "(ok)" as unknown);
  }
  paneFocus(pane: string) {
    return this.call("paneFocus", [pane], () => {
      const p = this.data.panes.find((x) => x.id === pane);
      if (!p) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      for (const x of this.data.panes) if (x.tab === p.tab) x.focused = x.id === pane;
      this.emit({ type: "pane", action: "focused", pane, tab: p.tab, workspace: p.workspace });
      return "(ok)" as unknown;
    });
  }
  tabFocus(tab: string) {
    return this.call("tabFocus", [tab], () => "(ok)" as unknown);
  }
  workspaceFocus(workspace: string) {
    return this.call("workspaceFocus", [workspace], () => {
      for (const w of this.data.workspaces) w.focused = w.id === workspace;
      this.emit({ type: "workspace", action: "focused", workspace });
      return "(ok)" as unknown;
    });
  }
  layoutApply(tab: string, preset?: string, board?: string) {
    return this.call("layoutApply", [tab, preset, board], () => ({ tab, preset }) as unknown);
  }

  // --- events ---

  async nextEvents(cursor: string | null, kinds: string[], timeoutSec = 25): Promise<EventBatch> {
    this.calls.push(["nextEvents", [cursor, kinds, timeoutSec]]);
    this.online();
    const from = cursor === null ? this.log.length : Number(cursor);
    const take = (): EventBatch | null => {
      if (this.resetNext) {
        this.resetNext = false;
        return { cursor: String(this.log.length), reset: true, events: [] };
      }
      if (this.state.state !== "online") throw new Error("connection closed");
      const events = this.log
        .slice(from)
        .filter((e) => kinds.length === 0 || kinds.some((k) => kindOf(e).startsWith(k)));
      if (this.log.length > from && events.length > 0) return { cursor: String(this.log.length), reset: false, events };
      return null;
    };
    const now = take();
    if (now) return now;
    return new Promise<EventBatch>((resolve, reject) => {
      const self = this;
      const t = setTimeout(() => {
        const i = self.eventWaiters.indexOf(check);
        if (i >= 0) self.eventWaiters.splice(i, 1);
        resolve({ cursor: String(self.log.length), reset: false, events: [] });
      }, timeoutSec * 1000);
      function check() {
        try {
          const b = take();
          if (b) {
            clearTimeout(t);
            resolve(b);
          } else {
            self.eventWaiters.push(check);
          }
        } catch (e) {
          clearTimeout(t);
          reject(e);
        }
      }
      this.eventWaiters.push(check);
    });
  }
}

/** The host's kind string of a decoded event (`task.done`, `pane.focused`, ...). */
export function kindOf(e: JgEvent): string {
  switch (e.type) {
    case "ledger":
    case "unknown":
      return e.kind;
    case "agent_status":
      return "pane.agent_status_changed";
    case "output_matched":
      return "pane.output_matched";
    default:
      return `${e.type}.${e.action}`;
  }
}

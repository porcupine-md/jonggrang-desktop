// An in-memory host for tests and offline runs. Tests use `new MockBackend()`
// over `mockData()`: one machine, one project with a small team, two
// workspaces. The app under `JG_MOCK=1` uses `MockBackend.demo()`: the richer
// host in mock-data/ (two machines, two projects, six agents in every status,
// long scrollback that grows on a timer). Actions change the data and emit
// the events a real host would. Tests drive it with `emit`, `setPaneText`
// and `setConn`.

import type { Backend } from "./backend";
import { handled } from "./promise";
import type {
  GateLog,
  MachineInstall,
  Agent,
  AgentFeatures,
  AgentPromptOptions,
  AgentSummary,
  HarnessInfo,
  HostLeaseRequest,
  HostNeedsInput,
  HostPing,
  OpenedShell,
  HostPrompt,
  HostTranscriptEvent,
  Board,
  ConnState,
  EventBatch,
  FilesListOptions,
  GitDiffOptions,
  Grant,
  GrepOptions,
  JgEvent,
  LayoutInfo,
  LedgerDelta,
  MarkSeenInput,
  PairHandle,
  PairRequest,
  PairStep,
  PaneReadOptions,
  PaneStreamEvent,
  Machine,
  Pane,
  PendingConfirm,
  TaskLedger,
  SavedSshMachine,
  ProjectList,
  Tab,
  TaskDetail,
  TaskSummary,
  Workspace,
  ReviewQueue,
} from "./types";
import { demoData, type MockExtras } from "./mock-data/demo";
import { runLive } from "./mock-data/live";
import * as v48 from "./mock-data/v048";
import { v4Data } from "./mock-data/v4";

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
/** The cell after a row's last character (SGR stripped): where a terminal leaves its cursor. */
const lastCol = (row: string) => [...row.replace(/\x1b\[[0-9;:]*[A-Za-z]/g, "")].length;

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
  /** Host confirms already pending when the app connects (`pendingConfirms`); kept
   * current by emitted host.confirm_pending / host.confirm_resolved events. */
  confirms?: PendingConfirm[];
  /** task_ledger entries (claim time, commit) as events_history would give them. */
  taskLedger?: TaskLedger[];
  /** gate_log text by task id (0.49). */
  gateLogs?: Record<string, string>;
  /** review_list as the host answers it; derived from the board when absent. */
  reviewQueue?: ReviewQueue;
}

export { demoData, type MockExtras };
export { v4Data, V4_AGENTS, V4_SCREENS } from "./mock-data/v4";

/** The built-in "This computer" entry (listed, unsaved, while a local jonggrang is found). */
export const MOCK_LOCAL: Machine = {
  name: "This computer",
  id: "local",
  ticket: "",
  mode: "control",
  added: 0,
  expires: null,
  transport: "local",
  store: "builtin",
  lite_fallback: [],
  kind: "local",
  target: null,
};

/** The conn state a failing ssh connect ends in, from the `[code]` of its error. */
function failedState(reason: string): Partial<ConnState> {
  const code = /\[([a-z_]+)\]/.exec(reason)?.[1];
  if (code === "ssh_auth" || code === "ssh_host_key") return { state: "not_paired", reason: `not paired with the host: ${reason}` };
  if (code === "jonggrang_old") return { state: "incompatible", reason: `protocol version mismatch: ${reason}` };
  return { state: "offline", attempt: 1, retry_in_ms: 4000, reason: `host unreachable: ${reason}` };
}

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
  /** False acts like a mobile build: ssh/local calls reject `unsupported:`. */
  stdioSupported = true;
  /** A local jonggrang is found: "This computer" is listed. */
  localFound = false;
  /** Real-host shape: team_status without a project is refused while no project is in scope (project_ambiguous). */
  ambiguousProject = false;
  /** team_status of projects other than the current one (teamStatusOf), by project name. */
  projectBoards: Record<string, Board> = {};
  /** jonggrang's own saved ssh machines (suggestions). */
  savedSsh: SavedSshMachine[] = [];
  /** Whether the core can set an ssh/local machine's session. */
  sessionSupport = true;
  /** Connecting to an ssh target here fails with this error text (`[ssh_auth] …`). */
  sshFailures: Record<string, string> = {};

  private state: ConnState = { state: "idle", machine: null, project: null };
  private stateWaiters: Waiter[] = [];
  private seq = 0;
  private log: JgEvent[] = [];
  private eventWaiters: Waiter[] = [];
  private resetNext = false;
  private stopLive: (() => void) | null = null;

  /** 0.48 state: split trees per tab, the git repo, tools the host lists. */
  layouts: Record<string, LayoutInfo> = {};
  git = v48.mockGit();
  /** Tools this host lists; drop names to act like an older host (calls then reject `unsupported:`). */
  tools: string[] = [...MOCK_TOOLS];
  /** Grant at initialize; set null to act like a 0.47 host. */
  grantValue: Grant | null = { mode: "full", session: "main", projects: [], sessions: [] };
  /** Live pane watchers: pane → callbacks. */
  private streams = new Map<string, Set<(e: PaneStreamEvent) => void>>();

  constructor(data: MockData = mockData()) {
    this.data = data;
    v48.withProgramStatus(this.data.panes);
  }

  /** The demo host (`JG_MOCK=1`): demo data plus the live clock. */
  static demo(tickMs = 1500): MockBackend {
    const m = new MockBackend(demoData());
    m.localFound = true;
    m.savedSsh = [
      { id: "p1", label: "gpu box", target: "me@gpu.lan", session: "main", enabled: true },
      { id: "p2", label: "build", target: "me@build.lan", session: null, enabled: true },
    ];
    m.startLive(tickMs);
    return m;
  }

  /** The v4 fixture host: an agent in every §2 state, a user review lane, a host
   * confirm and gate logs (mock-data/v4.ts). No live clock; `pane.output` on. */
  static v4(): MockBackend {
    const m = new MockBackend(v4Data());
    m.outputEvents = true;
    return m;
  }

  /** The v4 fixture on a 0.50 host: the 0.50 tools listed, agent `state` / `needs_input` /
   * context tokens on team_status, a host transcript for worker-3 (pi keeps none: unsupported),
   * the host prompt queue, agent_interrupt and harness_status. */
  static v50(): MockBackend {
    const m = MockBackend.v4();
    m.tools = [...m.tools, ...MOCK_TOOLS_050];
    const set = (name: string, patch: Partial<AgentSummary>) => {
      const a = m.data.board.agents.find((x) => x.name === name);
      if (a) Object.assign(a, patch);
    };
    for (const a of m.data.board.agents as AgentSummary[]) a.state = a.status === "working" ? "working" : "idle";
    set("worker-1", { state: "needs_input", state_since: 1798790000, needs_input: { text: "Bash: rm -rf dist", answer_keys: ["1", "2", "3"] } });
    set("worker-2", { state: "needs_input", state_since: 1798790100, needs_input: { text: "Which database should the signup flow use?", answer_keys: [] } });
    set("worker-3", { state: "working", state_since: 1798790200, context_tokens: 84000, context_budget: 200000 });
    m.transcripts["worker-3"] = [
      { id: "e1", kind: "user", text: "You are worker-3. Call task_next and do the task." },
      { id: "e2", kind: "assistant", text: "I'll add the REST routes." },
      { id: "e3", kind: "tool_use", text: "", name: "Edit", input_summary: "src/api/routes.ts" },
      { id: "e4", kind: "tool_result", text: "", ok: true, summary: "Updated src/api/routes.ts with 12 additions" },
    ];
    return m;
  }

  /** The v50 fixture on a 0.52 host: the lease-request tools; tasks with claimed_at / commit /
   * files (task_get with commit and gate); agents with last_tool, a live model, launch_model and
   * permission_mode; needs_input with kind, tool/target and the pane's options. One open lease
   * request (worker-2 asks for worker-3's src/api/**). */
  static v52(): MockBackend {
    const m = MockBackend.v50();
    m.tools = [...m.tools, ...MOCK_TOOLS_052];
    const now = 1798790000;
    const meta: Record<string, { claimed_at: number | null; commit: string | null; files: number }> = {
      "login-form": { claimed_at: now - 600, commit: null, files: 2 },
      signup: { claimed_at: now - 500, commit: null, files: 0 },
      "api-routes": { claimed_at: now - 400, commit: null, files: 3 },
      billing: { claimed_at: now - 900, commit: null, files: 1 },
      docs: { claimed_at: null, commit: null, files: 0 },
      theme: { claimed_at: now - 3000, commit: "a1b2c3d4e5", files: 4 },
      "api-auth": { claimed_at: now - 1200, commit: "9f8e7d6c5b", files: 2 },
      search: { claimed_at: null, commit: null, files: 0 },
    };
    for (const t of m.data.board.tasks) Object.assign(t, meta[t.id] ?? { claimed_at: null, commit: null, files: 0 });
    Object.assign(m.data.tasks.theme, { commit: "a1b2c3d4e5", gate: { passed: true, at: now - 2000, summary: null } });
    Object.assign(m.data.tasks.billing, { commit: null, gate: { passed: false, at: now - 100, summary: "2 tests failed" } });
    for (const a of m.data.board.agents as AgentSummary[]) {
      Object.assign(a, { last_tool: null, launch_model: a.model ?? null, permission_mode: a.harness === "claude" ? "default" : null });
    }
    const set = (name: string, patch: Partial<AgentSummary>) => {
      const a = m.data.board.agents.find((x) => x.name === name);
      if (a) Object.assign(a, patch);
    };
    set("worker-1", {
      needs_input: {
        kind: "permission",
        text: "Claude needs your permission to use Bash",
        tool: "Bash",
        target: "rm -rf dist",
        options: [
          { key: "1", label: "Yes" },
          { key: "2", label: "Yes, and don't ask again for rm commands" },
          { key: "3", label: "Yes, and switch to auto mode" },
          { key: "4", label: "No, and tell Claude what to do differently (esc)" },
        ],
        options_source: "pane",
        answer_keys: ["1", "2", "3", "4"],
        pending: 1,
      },
    });
    set("worker-3", {
      model: "claude-opus-5-5",
      launch_model: "sonnet",
      permission_mode: "acceptEdits",
      last_tool: { name: "Edit", input_summary: "src/api/users.ts", at: now + 190, added: 9, removed: 1 },
    });
    m.leaseRequestList = [{ id: 1, path: "src/api/users.ts", reason: "needs the user type", from_task: "signup", from_agent: "worker-2", to_task: "api-routes", to_agent: "worker-3", glob: "src/api/**", at: now }];
    return m;
  }

  /** The v52 fixture on a 0.53 host: the interactive terminal (pane_open_shell / pane_write /
   * pane_resize; shells it opened need no confirm) and ping. Agent state is the host's as is. */
  static v53(): MockBackend {
    const m = MockBackend.v52();
    m.tools = [...m.tools, ...MOCK_TOOLS_053];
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
    for (const e of events) {
      if (e.type !== "host") continue;
      const raw = e.raw ?? {};
      const id = typeof raw.id === "string" ? raw.id : null;
      if (!id) continue;
      const list = this.data.confirms ?? [];
      if (e.what === "confirm_pending" && !list.some((c) => c.id === id)) {
        this.data.confirms = [...list, { ...(raw as Partial<PendingConfirm>), id, tool: String(raw.tool ?? ""), at_ms: (raw.at_ms as number | undefined) ?? Date.now() }];
      } else if (e.what === "confirm_resolved") {
        this.data.confirms = list.filter((c) => c.id !== id);
      }
    }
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

  /** Whether `appendPane` emits `pane.output` as a 0.48 host does (off by default: older tests count events). */
  outputEvents = false;

  /** Appends output to a pane (keeps the last MAX_PANE_LINES lines). */
  appendPane(pane: string, text: string): void {
    const next = (this.data.paneText[pane] ?? "") + text;
    this.data.paneText[pane] = tail(next, MAX_PANE_LINES);
    if (this.outputEvents) {
      const p = this.data.panes.find((x) => x.id === pane);
      this.emit({ type: "pane_change", what: "output", pane, tab: p?.tab ?? null, workspace: p?.workspace ?? null, project: p?.project ?? null, raw: {} });
    }
    const raw = v48.colorize(text).replace(/\n/g, "\r\n");
    for (const fn of [...(this.streams.get(pane) ?? [])]) fn({ type: "data", text: raw });
  }

  /** Ends every watch of `pane` with `exit` (the pane closed). */
  closePaneStream(pane: string): void {
    for (const fn of [...(this.streams.get(pane) ?? [])]) fn({ type: "exit" });
    this.streams.delete(pane);
  }

  /** Number of live watches of `pane` (tests). */
  streamCount(pane: string): number {
    return this.streams.get(pane)?.size ?? 0;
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
      pane.program_status = v48.programStatusOf(pane);
      pane.unseen = !pane.program_status.seen;
    }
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

  /** Whether ledger events carry `data.delta` (a 0.48 host); false acts like an older host. */
  deltas = true;

  /** Emits a ledger event, as the host does on every board change, with the
   * delta a 0.48 host attaches (unless `deltas` is false). */
  ledger(family: "task" | "review" | "agent" | "lease", action: string, task?: string, agent?: string): void {
    this.seq += 1;
    const delta = this.deltas ? this.deltaOf(task, agent) : null;
    this.emit({
      type: "ledger",
      family,
      action,
      kind: `${family}.${action}`,
      seq: this.seq,
      task,
      agent,
      project: this.state.project ?? "app",
      ...(delta ? { delta, data: { delta } } : {}),
    });
  }

  /** The state a write left behind, as jg-core's delta.rs builds it: the task
   * (null when gone) and its leases, and the agent. The mock's agent row also
   * carries its team_status extras (harness, model, usage), which a real delta
   * does not. */
  private deltaOf(task?: string, agent?: string): LedgerDelta | null {
    const d: LedgerDelta = {};
    const b = this.data.board;
    if (task) {
      const t = b.tasks.find((x) => x.id === task);
      const detail = this.data.tasks[task];
      d.task = t
        ? { id: t.id, title: t.title, status: t.status ?? null, assignee: t.assignee ?? null, role: detail?.role ?? null, paths: detail?.paths ?? [], deps: t.deps ?? [] }
        : null;
      d.leases = b.leases.filter((l) => l.task === task).map((l) => ({ glob: l.glob, holder: l.holder ?? null }));
    }
    if (agent) {
      const a = b.agents.find((x) => x.id === agent || x.name === agent);
      if (a) d.agent = { ...clone(a), pane_id: typeof a.pane === "string" ? a.pane : null } as LedgerDelta["agent"];
    }
    return Object.keys(d).length > 0 ? d : null;
  }

  /** Emits a CI event (`ci.run` etc.), as a host with CI hooks does. */
  ci(action: string, data: Record<string, unknown>): void {
    const kind = `ci.${action}`;
    this.emit({ type: "unknown", kind, raw: { kind, project: this.data.board.project ?? null, at_ms: Date.now(), data } });
  }

  /** Emits `notify.sent` (a notification the host pushed). */
  notify(title: string, body?: string): void {
    this.emit({ type: "unknown", kind: "notify.sent", raw: { kind: "notify.sent", project: this.data.board.project ?? null, at_ms: Date.now(), data: { title, body } } });
  }

  /** Demo: shows another project's board (boards are kept per project in extras). */
  /** A project ref as the host takes it (a name or a root path), as the project's name. */
  private projectName(ref: string | null | undefined): string | null {
    if (!ref) return null;
    return this.data.projects.projects.find((p) => p.path === ref)?.name ?? ref;
  }

  private selectProject(ref: string | null | undefined): void {
    const project = this.projectName(ref);
    const boards = this.data.extras?.boards;
    if (!boards || !project || !boards[project]) return;
    const current = this.data.projects.projects.find((p) => p.path === this.data.board.project)?.name;
    if (!current || current === project) return;
    boards[current] = { board: this.data.board, tasks: this.data.tasks };
    this.data.board = boards[project].board;
    this.data.tasks = boards[project].tasks;
    delete boards[project];
  }

  /** Demo: answers a pending permission prompt in `pane` with y / 1 / 2 (true) or n / esc / 3 (false). */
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
    if (k === "y" || k === "yes" || k === "1" || k === "2" || k === "enter") return true;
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
    return this.call("machines", [], () => {
      const local = this.localFound && this.stdioSupported && !this.data.machines.some((m) => m.transport === "local");
      return local ? [MOCK_LOCAL, ...this.data.machines] : this.data.machines;
    });
  }
  private stdio(): void {
    if (!this.stdioSupported) throw new Error("unsupported: ssh and local connections are desktop only (macOS, Linux)");
  }
  private findMachine(machine: string): Machine | undefined {
    return this.data.machines.find((m) => m.name === machine || m.id === machine);
  }
  addSshMachine(target: string, label?: string, session?: string) {
    return this.call("addSshMachine", [target, label, session], () => {
      this.stdio();
      const t = target.trim();
      if (!/^[^\s@]+@?[^\s@]*$/.test(t) || t === "" || t.endsWith("@")) throw new Error(`invalid input: bad ssh target ${JSON.stringify(t)}`);
      const id = `ssh:${t}`;
      this.data.machines = this.data.machines.filter((m) => m.id !== id);
      const m: Machine = { name: label?.trim() || t, id, ticket: t, mode: "control", added: 1767139200, expires: null, transport: "ssh", store: "app", lite_fallback: [], kind: "ssh", target: t, session: session ?? null };
      this.data.machines.push(m);
      return m;
    });
  }
  addLocalMachine(label?: string) {
    return this.call("addLocalMachine", [label], () => {
      this.stdio();
      if (!this.localFound) throw new Error("refused by the host: [jonggrang_missing] jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin/jonggrang)");
      const m: Machine = { ...MOCK_LOCAL, name: label?.trim() || MOCK_LOCAL.name, store: "app", added: 1767139200 };
      this.data.machines = [m, ...this.data.machines.filter((x) => x.transport !== "local")];
      return m;
    });
  }
  savedSshMachines() {
    return this.call("savedSshMachines", [], () => {
      this.stdio();
      return this.savedSsh;
    });
  }
  /** What `machineInstall` answers per ssh target: a result, or an error text to throw. Unlisted
   * targets install 0.53.0 from this computer's binary. */
  installs: Record<string, MachineInstall | string> = {};
  machineInstall(target: string): Promise<MachineInstall> {
    return this.call("machineInstall", [target], (): MachineInstall => {
      this.stdio();
      if (!this.localFound) throw new Error("refused by the host: [jonggrang_missing] jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin/jonggrang)");
      const r = this.installs[target.trim()];
      if (typeof r === "string") throw new Error(r);
      return r ?? { target: target.trim(), installed: true, version: "0.53.0", path: "~/.local/bin/jonggrang", was: null, source: "local", platform: "linux-x86_64" };
    });
  }
  localAvailable() {
    return this.stdioSupported && this.localFound;
  }
  /** Where the mock pretends the local jonggrang lives (null: not found). */
  localPath = "/home/me/.local/bin/jonggrang";
  localJonggrangPath() {
    return this.localAvailable() ? this.localPath : null;
  }
  renameMachine(machine: string, name: string) {
    return this.call("renameMachine", [machine, name], () => {
      const m = this.findMachine(machine);
      if (!m) throw new Error(`no machine ${machine}`);
      const n = name.trim();
      if (n === "") throw new Error("invalid input: empty name");
      if (this.data.machines.some((x) => x !== m && x.name === n)) throw new Error(`invalid input: a machine named ${n} exists`);
      if (this.state.machine === m.name) this.state = { ...this.state, machine: n };
      m.name = n;
      return m;
    });
  }
  canSetSession() {
    return this.sessionSupport;
  }
  setMachineSession(machine: string, session: string | null) {
    return this.call("setMachineSession", [machine, session], () => {
      if (!this.sessionSupport) throw new Error("unsupported: this build cannot set a machine's session");
      const m = this.findMachine(machine);
      if (!m) throw new Error(`no machine ${machine}`);
      m.session = session?.trim() || null;
      this.moveSession(m, m.session);
      return m;
    });
  }
  /** As setMachineSession for this connection only: the saved machine keeps its session. */
  followMachineSession(machine: string, session: string | null) {
    return this.call("followMachineSession", [machine, session], () => {
      if (!this.sessionSupport) throw new Error("unsupported: this build cannot set a machine's session");
      const m = this.findMachine(machine);
      if (!m) throw new Error(`no machine ${machine}`);
      const s = session?.trim() || null;
      this.moveSession(m, s);
      return { ...m, session: s };
    });
  }
  private moveSession(m: Machine, session: string | null): void {
    if (this.state.machine !== m.name) return;
    // The operator is now scoped to that session: the host reports it as the current one.
    const scope = session ?? "main";
    this.data.projects = { ...this.data.projects, session: scope };
    if (this.grantValue) this.grantValue = { ...this.grantValue, session: scope };
    this.reconnect();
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
    const saved = this.findMachine(machine);
    if (!saved) {
      throw new Error(`no machine ${machine}`);
    }
    this.selectProject(project);
    this.setConn({ state: "connecting", attempt: 1, machine, project: project ?? null });
    const kind = saved.kind ?? saved.transport;
    const failure = kind === "ssh" ? this.sshFailures[saved.target ?? ""] : undefined;
    const transport = kind === "ssh" || kind === "local" ? kind : "mock";
    setTimeout(() => {
      if (this.state.machine === machine && this.state.state === "connecting") {
        if (failure) this.setConn({ attempt: undefined, ...failedState(failure) });
        else this.setConn({ state: "online", transport, mode: transport === "mock" ? "full" : saved.mode, attempt: undefined, reason: undefined, retry_in_ms: undefined });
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
    return this.call("sessions", [], () => (this.online(), { scope: "main", sessions: this.sessionList }));
  }
  teamStatus() {
    return this.call("teamStatus", [], () => {
      this.online();
      if (this.ambiguousProject && !this.state.project) throw new Error("pass project: more than one project (or none) is in scope");
      return this.data.board;
    });
  }
  teamStatusOf(ref: string) {
    return this.call("teamStatusOf", [ref], () => {
      this.online();
      const project = this.projectName(ref) ?? ref;
      const current = this.data.projects.projects.find((p) => p.path === this.data.board.project)?.name;
      if (project === current) return this.data.board;
      const b = this.projectBoards[project] ?? this.data.extras?.boards?.[project]?.board;
      if (!b) throw new Error(`no project ${project}`);
      return b;
    });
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
  // --- 0.50 agent API ---

  /** Host transcripts by agent name (0.50); an agent without one answers `supported: false`. */
  transcripts: Record<string, HostTranscriptEvent[]> = {};
  /** The host's prompt queue (0.50). */
  hostQueue: HostPrompt[] = [];
  private promptSeq = 0;
  /** Harnesses `harness_status` reports (0.50). */
  harnesses: HarnessInfo[] = [
    { harness: "claude", installed: true, path: "/usr/local/bin/claude", version: "2.1.0", logged_in: true, logged_in_source: "credential_file", how: "credentials file", transcript: true },
    { harness: "codex", installed: false, logged_in: false, transcript: false },
    { harness: "pi", installed: true, path: "/usr/local/bin/pi", version: "0.9.1", logged_in: "unknown", transcript: false },
  ];

  private agentOf(agent: string): AgentSummary {
    const a = this.data.board.agents.find((x) => x.name === agent || x.id === agent) as AgentSummary | undefined;
    if (!a) throw new Error(`no agent ${agent}`);
    return a;
  }

  /** Test control: the host reports `agent`'s new state (patches team_status, emits agent.state). */
  setAgentState(agent: string, state: string, needs_input: HostNeedsInput | null = null): void {
    const a = this.agentOf(agent);
    const since = Math.floor(Date.now() / 1000);
    const from = a.state ?? null;
    Object.assign(a, { state, state_since: since, needs_input: state === "needs_input" ? needs_input : null });
    this.emit({ type: "agent_state", agent: a.id, project: this.data.board.project ?? null, state, from, since, needs_input: a.needs_input ?? null, raw: this.agentStateRaw(a, state, from, since) });
  }

  /** Test control (0.52): the agent's last_tool / live model / permission_mode change (patches
   * team_status, emits agent.state with `from` equal to `state`). */
  setAgentLive(agent: string, patch: Pick<AgentSummary, "last_tool" | "model" | "permission_mode" | "context_budget">): void {
    const a = this.agentOf(agent);
    Object.assign(a, patch);
    const state = a.state ?? null;
    const since = a.state_since ?? null;
    this.emit({ type: "agent_state", agent: a.id, project: this.data.board.project ?? null, state, from: state, since, needs_input: a.needs_input ?? null, raw: this.agentStateRaw(a, state, state, since) });
  }

  /** The host's agent.state event object: 0.52 fields in `data` only when the agent has them. */
  private agentStateRaw(a: AgentSummary, state: string | null, from: string | null, since: number | null): unknown {
    const data: Record<string, unknown> = { state, from, since, detail: a.needs_input ?? null };
    for (const k of ["last_tool", "model", "launch_model", "permission_mode", "context_budget"] as const) if (k in a) data[k] = a[k];
    return { kind: "agent.state", agent: a.id, project: this.data.board.project ?? null, data };
  }

  /** Test control: `agent`'s host transcript grows (emits agent.transcript). */
  appendTranscript(agent: string, ...events: HostTranscriptEvent[]): void {
    const a = this.agentOf(agent);
    const list = (this.transcripts[a.name] ??= []);
    const from = String(list.length);
    list.push(...events);
    this.emit({ type: "agent_transcript", agent: a.id, project: this.data.board.project ?? null, harness: String(a.harness ?? a.kind ?? "claude"), cursor: String(list.length), from, reset: false });
  }

  private promptEvent(p: HostPrompt): void {
    this.emit({ type: "agent_prompt", agent: p.agent, project: this.data.board.project ?? null, id: p.id, status: p.status, position: p.position });
  }

  private renumber(agent: string): void {
    let n = 0;
    for (const p of this.hostQueue) if (p.agent === agent && p.status === "queued") p.position = ++n;
  }

  agentFeatures() {
    return this.call("agentFeatures", [], (): AgentFeatures => {
      this.online();
      const has = (t: string) => this.tools.includes(t);
      const f: AgentFeatures = { transcript: has("agent_transcript"), agent_state: has("agent_transcript"), prompt_queue: has("agent_prompt_list"), interrupt: has("agent_interrupt"), harness_status: has("harness_status") };
      // 0.53 only: older hosts' replies keep their shape (tests compare them).
      if (has("ping")) Object.assign(f, { shell: has("pane_open_shell"), ping: true, v053: true });
      return f;
    });
  }
  agentTranscript(agent: string, after?: string | null, limit?: number) {
    return this.call("agentTranscript", [agent, after, limit], () => {
      this.online();
      this.needs("agent_transcript");
      const a = this.agentOf(agent);
      const list = this.transcripts[a.name];
      const harness = String(a.harness ?? a.kind ?? "claude");
      if (!list) return { agent: a.id, name: a.name, harness, supported: false, events: [], cursor: "0" };
      const from = after ? Number(after) : 0;
      const to = limit ? Math.min(list.length, from + limit) : list.length;
      return { agent: a.id, name: a.name, harness, supported: true, events: list.slice(from, to), cursor: String(to), last_id: list[to - 1]?.id ?? null, more: to < list.length, reset: false };
    });
  }
  agentPromptList(agent?: string) {
    return this.call("agentPromptList", [agent], () => {
      this.online();
      this.needs("agent_prompt_list");
      const id = agent ? this.agentOf(agent).id : null;
      return { project: String(this.data.board.project ?? ""), prompts: this.hostQueue.filter((p) => p.status === "queued" && (!id || p.agent === id)) };
    });
  }
  agentPromptCancel(id: number) {
    return this.call("agentPromptCancel", [id], () => {
      this.online();
      this.needs("agent_prompt_cancel");
      const p = this.hostQueue.find((x) => x.id === id && x.status === "queued");
      if (!p) throw new Error(`no queued prompt ${id}`);
      p.status = "cancelled";
      p.position = 0;
      this.renumber(p.agent);
      this.promptEvent(p);
      return { id, status: "cancelled" } as unknown;
    });
  }
  agentPromptSendNow(id: number, interrupt?: boolean) {
    return this.call("agentPromptSendNow", [id, interrupt], () => {
      this.online();
      this.needs("agent_prompt_send_now");
      const p = this.hostQueue.find((x) => x.id === id && x.status === "queued");
      if (!p) throw new Error(`no queued prompt ${id}`);
      this.deliver(p);
      return { id, status: "delivered" } as unknown;
    });
  }
  private deliver(p: HostPrompt): void {
    p.status = "delivered";
    p.position = 0;
    this.renumber(p.agent);
    this.promptEvent(p);
    const a = this.agentOf(p.agent);
    if (this.transcripts[a.name]) this.appendTranscript(a.name, { id: `u${p.id}`, kind: "user", text: p.body });
  }
  /** Test control: the host delivers `agent`'s next queued prompt (its turn ended). */
  deliverNext(agent: string): void {
    const id = this.agentOf(agent).id;
    const p = this.hostQueue.find((x) => x.agent === id && x.status === "queued");
    if (p) this.deliver(p);
  }
  agentInterrupt(agent: string, pane?: string) {
    return this.call("agentInterrupt", [agent, pane], () => {
      this.online();
      if (!this.tools.includes("agent_interrupt")) {
        if (!pane) throw new Error("unsupported: unknown tool: agent_interrupt");
        return "(ok)" as unknown;
      }
      this.agentOf(agent);
      return { interrupted: true } as unknown;
    });
  }
  harnessStatus() {
    return this.call("harnessStatus", [], () => (this.online(), this.needs("harness_status"), { harnesses: this.harnesses }));
  }

  // --- 0.52 lease requests ---
  /** Open lease requests (`lease_requests`), oldest first. */
  leaseRequestList: HostLeaseRequest[] = [];
  leaseRequests() {
    return this.call("leaseRequests", [], () => (this.online(), this.needs("lease_requests"), [...this.leaseRequestList]));
  }
  leaseRelease(task: string, glob: string, commit?: boolean) {
    return this.call("leaseRelease", [task, glob, commit], () => {
      this.online();
      this.needs("lease_release");
      const b = this.data.board;
      const gone = b.leases.filter((l) => l.task === task && l.glob === glob);
      if (gone.length === 0) throw new Error(`task ${task} holds no lease covered by ${glob}`);
      b.leases = b.leases.filter((l) => !gone.includes(l));
      const answered = this.leaseRequestList.filter((r) => r.to_task === task && r.glob === glob);
      this.leaseRequestList = this.leaseRequestList.filter((r) => !answered.includes(r));
      this.emit(this.leaseEvent("lease.released", task, { glob, commit: !!commit, requests: answered.map((r) => r.id) }));
      return { released: [glob], requests: answered.map((r) => r.id) } as unknown;
    });
  }
  leaseKeep(requestId: number, reason: string) {
    return this.call("leaseKeep", [requestId, reason], () => {
      this.online();
      this.needs("lease_keep");
      const r = this.leaseRequestList.find((x) => x.id === requestId);
      if (!r) throw new Error(`no open lease request ${requestId}`);
      this.leaseRequestList = this.leaseRequestList.filter((x) => x !== r);
      this.emit(this.leaseEvent("lease.kept", r.to_task ?? null, { request: requestId, reason }));
      return { kept: requestId } as unknown;
    });
  }
  /** Test control: an agent asks for a lease (emits lease.requested). */
  requestLease(r: HostLeaseRequest): void {
    this.leaseRequestList = [...this.leaseRequestList, r];
    this.emit(this.leaseEvent("lease.requested", r.to_task ?? null, { request: r.id, glob: r.glob }));
  }
  private leaseEvent(kind: string, task: string | null, data: Record<string, unknown>): JgEvent {
    return { type: "ledger", family: "lease", action: kind.slice(6), kind, project: this.data.board.project ?? null, task, agent: null, data };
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
  agentPrompt(agent: string, text: string, wait?: number, how?: AgentPromptOptions) {
    return this.call("agentPrompt", how ? [agent, text, wait, how] : [agent, text, wait], () => {
      if (how && (how.queue !== undefined || how.answer !== undefined)) this.needs("agent_prompt_list");
      if (this.tools.includes("agent_prompt_list")) {
        const a = this.agentOf(agent);
        const busy = a.state === "working" || a.state === "needs_input";
        const answerNow = how?.answer && a.state === "needs_input";
        if (how?.queue === true || (how?.queue !== false && busy && !answerNow)) {
          const p: HostPrompt = { id: ++this.promptSeq, agent: a.id, name: a.name, sender: "operator", body: text, answer: !!how?.answer, status: "queued", position: 0 };
          this.hostQueue.push(p);
          this.renumber(a.id);
          this.promptEvent(p);
          return { queued: true, queued_id: p.id, position: p.position, agent: a.id } as unknown;
        }
        if (this.transcripts[a.name]) this.appendTranscript(a.name, { id: `u${++this.promptSeq}`, kind: "user", text });
      }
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
  private shellSeq = 0;
  /** A new shell pane in `tab` (pane_split / tab_create), with an empty prompt. */
  private addShell(workspace: string | null | undefined, tab: string, cwd?: string, session?: string | null, name?: string): Pane {
    const bare = `${workspace ?? "w1"}:p${100 + ++this.shellSeq}`;
    const id = session ? `${session}/${bare}` : bare;
    // 0.54: a `name` titles the pane (pane_list `name` and `title`).
    const p: Pane = { id, workspace, tab, title: name ?? "shell", cwd: cwd ?? null, focused: false, kind: "shell", project: cwd ?? null };
    if (name) p.name = name;
    if (session) Object.assign(p, { session, qualified_id: id });
    this.data.panes.push(p);
    this.data.paneText[id] = "$ ";
    this.emit({ type: "pane", action: "created", pane: id, tab, workspace: workspace ?? undefined });
    return p;
  }
  paneSplit(pane: string, cwd?: string, direction?: string, name?: string) {
    return this.call("paneSplit", [pane, cwd, direction, name], () => {
      const from = this.data.panes.find((x) => x.id === pane);
      if (!from) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      const p = this.addShell(from.workspace, from.tab ?? "w1:t1", cwd, from.session, name);
      // candi's reply as the host passes it through (jg-runtime fixtures/pane_split.json): a bare id.
      return { type: "pane_info", pane: this.paneInfo(p) } as unknown;
    });
  }
  tabCreate(label?: string, cwd?: string, workspace?: string, focus?: boolean, name?: string) {
    return this.call("tabCreate", [label, cwd, workspace, focus, name], () => {
      const ws = workspace ?? this.data.workspaces.find((w) => w.focused)?.id ?? "w1";
      const tab = `${ws}:t${10 + this.data.tabs.length}`;
      this.data.tabs.push({ id: tab, workspace: ws, label: label ?? "shell", focused: !!focus, panes: 1 });
      const p = this.addShell(ws, tab, cwd, undefined, name);
      // As fixtures/tab_create.json: the new tab's root pane and the tab.
      return {
        type: "tab_created",
        root_pane: this.paneInfo(p),
        tab: { tab_id: tab, workspace_id: ws, label: label ?? "shell", focused: !!focus, pane_count: 1 },
      } as unknown;
    });
  }
  /** candi's pane_info object for `p` (bare pane_id, as candi knows no sessions). */
  private paneInfo(p: Pane) {
    const bare = p.id.includes("/") ? p.id.slice(p.id.indexOf("/") + 1) : p.id;
    return { pane_id: bare, tab_id: p.tab, workspace_id: p.workspace, cwd: p.cwd, focused: p.focused, agent_status: "unknown" };
  }
  paneClose(pane: string) {
    return this.call("paneClose", [pane], () => {
      const i = this.data.panes.findIndex((x) => x.id === pane);
      if (i < 0) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      const [p] = this.data.panes.splice(i, 1);
      delete this.data.paneText[pane];
      this.ownedPanes.delete(pane);
      this.emit({ type: "pane", action: "closed", pane, tab: p.tab ?? undefined, workspace: p.workspace ?? undefined });
      return "(ok)" as unknown;
    });
  }
  /** 0.53: panes this connection opened (pane_open_shell): typing and resize need no confirm. */
  ownedPanes = new Set<string>();
  /** Sizes pane_resize set, by pane. */
  paneSizes: Record<string, { cols: number; rows: number }> = {};
  /** 0.53: pane_write into a shell pane this connection does not own is refused as a real host's
   * operator does with nobody attached to confirm (true), or allowed (false). */
  writeNeedsConfirm = true;
  paneOpenShell(cwd?: string, command?: string, tab?: string, name?: string) {
    return this.call("paneOpenShell", [cwd, command, tab, name], () => {
      this.online();
      this.needs("pane_open_shell");
      const ws = this.data.workspaces.find((w) => w.focused)?.id ?? "w1";
      const tabId = tab ?? `${ws}:t${10 + this.data.tabs.length}`;
      if (!tab) this.data.tabs.push({ id: tabId, workspace: ws, label: "shell", focused: false, panes: 1 });
      const session = this.grantValue?.session ?? "main";
      const p = this.addShell(ws, tabId, cwd, session, name);
      this.ownedPanes.add(p.id);
      if (command) this.appendPane(p.id, `${command}\n`);
      const bare = p.id.slice(p.id.indexOf("/") + 1);
      return { pane: bare, qualified_id: p.id, session, tab: tabId, cwd: cwd ?? null, name: name ?? null, owned: true } as OpenedShell;
    });
  }
  paneWrite(pane: string, data: string) {
    return this.call("paneWrite", [pane, data], () => {
      this.online();
      this.needs("pane_write");
      const p = this.data.panes.find((x) => x.id === pane);
      if (!p) throw new Error(`[not_found] pane_write: no pane ${pane} in this operator's scope (see pane_list)`);
      if (this.writeNeedsConfirm && !p.agent && !this.ownedPanes.has(pane)) {
        throw new Error("[confirm_nobody] pane_write: pane_write denied: nobody attached to confirm (no candi client is attached to the operator's session)");
      }
      // A shell echoes what is typed; Enter runs `echo X` as a shell would.
      const out = data.replace(/\r/g, "\n");
      this.appendPane(pane, out);
      const m = /(?:^|\n|\$ )echo ([^\n]*)\n$/.exec((this.data.paneText[pane] ?? ""));
      if (m && data.endsWith("\r")) this.appendPane(pane, `${m[1]}\n$ `);
      return { written: data.length } as unknown;
    });
  }
  paneResize(pane: string, cols: number, rows: number) {
    return this.call("paneResize", [pane, cols, rows], () => {
      this.online();
      this.needs("pane_resize");
      if (!this.ownedPanes.has(pane)) throw new Error(`[refused] pane_resize: pane ${pane} is not one this connection opened`);
      this.paneSizes[pane] = { cols, rows };
      return { cols, rows } as unknown;
    });
  }
  ping() {
    return this.call("ping", [], (): HostPing => {
      this.online();
      if (this.tools.includes("ping")) return { rtt_ms: this.latency, server_time_ms: 1798790000000, version: "0.53.0", via: "ping" };
      this.needs("host_info");
      return { rtt_ms: this.latency, server_time_ms: null, version: null, via: "host_info" };
    });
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

  // --- 0.48 ---

  private needs(tool: string): void {
    if (!this.tools.includes(tool)) throw new Error(`unsupported: unknown tool: ${tool}`);
  }
  private layout(tab: string): LayoutInfo {
    if (!this.layouts[tab]) {
      const t = this.data.tabs.find((x) => x.id === tab || x.label === tab);
      if (!t) throw new Error(`no tab ${tab} in this operator's scope (see tab_list)`);
      this.layouts[t.id] = v48.layoutOf(t, this.data.panes);
      return this.layouts[t.id];
    }
    return this.layouts[tab];
  }
  toolNames() {
    return this.call("toolNames", [], () => (this.online(), this.tools));
  }
  grant() {
    return this.state.state === "online" ? clone(this.grantValue) : null;
  }
  paneStream(pane: string, onEvent: (e: PaneStreamEvent) => void, scrollback = 1000): () => void {
    this.calls.push(["paneStream", [pane, scrollback]]);
    let live = true;
    const fn = (e: PaneStreamEvent) => {
      if (!live) return;
      onEvent(e);
      if (e.type === "exit" || e.type === "lagged" || e.type === "end" || e.type === "error") stop();
    };
    const stop = () => {
      live = false;
      this.streams.get(pane)?.delete(fn);
    };
    setTimeout(() => {
      if (!live) return;
      try {
        this.online();
        this.needs("pane_read");
        const text = this.data.paneText[pane];
        if (text === undefined) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
        const rows = 40;
        const all = v48.colorize(text.replace(/\n$/, "")).split("\n");
        const screen = all.slice(-rows);
        const history = all.slice(0, -rows).slice(-scrollback);
        if (!this.streams.has(pane)) this.streams.set(pane, new Set());
        this.streams.get(pane)!.add(fn);
        fn({
          type: "snapshot",
          cols: 120,
          rows,
          alternate_screen: false,
          // After the last character of the last line, as a shell or a (y/n) prompt leaves it.
          cursor: { x: Math.min(lastCol(screen[screen.length - 1] ?? ""), 119), y: Math.max(0, screen.length - 1), visible: true, shape: 0 },
          scrollback: history.join("\n"),
          screen: screen.join("\n"),
          title: this.data.panes.find((p) => p.id === pane)?.title ?? null,
        });
      } catch (e) {
        fn({ type: "error", message: e instanceof Error ? e.message : String(e) });
      }
    }, this.latency);
    return stop;
  }
  paneReadAnsi(pane: string, o: PaneReadOptions = {}) {
    return this.call("paneReadAnsi", [pane, o], () => {
      const t = this.data.paneText[pane];
      if (t === undefined) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      const lines = t.replace(/\n$/, "").split("\n");
      const end = lines.length - (o.offset ?? 0);
      const n = o.screen ? 40 : (o.lines ?? 200);
      const page = lines.slice(Math.max(0, end - n), Math.max(0, end)).join("\n");
      return o.ansi ? v48.colorize(page) : page;
    });
  }
  keyNames() {
    return { names: [...MOCK_KEY_NAMES], modifiers: ["ctrl", "shift", "alt", "cmd", "hyper"] };
  }
  isValidKey(key: string) {
    const parts = key.split("+");
    const base = parts.pop() ?? "";
    if (!base || !parts.every((m) => ["ctrl", "shift", "alt", "cmd", "hyper"].includes(m))) return false;
    return MOCK_KEY_NAMES.includes(base) || /^f([1-9]|1[0-2])$/.test(base) || [...base].length === 1;
  }
  markSeen(i: MarkSeenInput) {
    return this.call("markSeen", [i], () => {
      this.needs("mark_seen");
      const hit = this.data.panes.filter((p) => i.all || p.id === i.pane || (i.workspace && p.workspace === i.workspace));
      for (const p of hit) {
        p.unseen = false;
        if (p.program_status) p.program_status.seen = true;
      }
      this.emit({ type: "host", what: "seen", raw: { panes: hit.map((p) => p.id), notifications: !!i.notifications, client: "jonggrang-desktop", at_ms: Date.now() } });
      return { panes: hit.map((p) => p.id) } as unknown;
    });
  }
  layoutGet(tab: string) {
    return this.call("layoutGet", [tab], () => (this.needs("layout_get"), this.layout(tab)));
  }
  splitResize(pane: string, ratio?: number, delta?: number) {
    return this.call("splitResize", [pane, ratio, delta], () => {
      this.needs("split_resize");
      const p = this.data.panes.find((x) => x.id === pane);
      if (!p?.tab) throw new Error(`no pane ${pane} in this operator's scope (see pane_list)`);
      const l = this.layout(p.tab);
      const split = v48.parentSplit(l.root, pane);
      if (!split) throw new Error(`${pane} is not in a split`);
      split.ratio = v48.clampRatio(ratio ?? (split.ratio ?? 0.5) + (delta ?? 0));
      this.emit({ type: "layout", tab: l.tab, workspace: l.workspace, raw: { kind: "layout.changed" } });
      return l;
    });
  }
  tabRename(tab: string, label: string) {
    return this.call("tabRename", [tab, label], () => {
      this.needs("tab_rename");
      const t = this.data.tabs.find((x) => x.id === tab);
      if (!t) throw new Error(`no tab ${tab}`);
      t.label = label;
      if (this.layouts[tab]) this.layouts[tab].label = label;
      this.emit({ type: "tab", action: "renamed", tab, workspace: t.workspace });
      return "(ok)" as unknown;
    });
  }
  tabMove(tab: string, position: number) {
    return this.call("tabMove", [tab, position], () => {
      this.needs("tab_move");
      const t = this.data.tabs.find((x) => x.id === tab);
      if (!t) throw new Error(`no tab ${tab}`);
      const same = this.data.tabs.filter((x) => x.workspace === t.workspace && x !== t);
      same.splice(Math.max(0, Math.min(same.length, position - 1)), 0, t);
      this.data.tabs = [...this.data.tabs.filter((x) => x.workspace !== t.workspace), ...same];
      this.emit({ type: "layout", tab, workspace: t.workspace, raw: { kind: "tab.moved", position } });
      return "(ok)" as unknown;
    });
  }
  filesList(o: FilesListOptions = {}) {
    return this.call("filesList", [o], () => {
      this.needs("files_list");
      const base = (o.path ?? "").replace(/^\.?\/?/, "").replace(/\/$/, "");
      const depth = o.depth ?? 1;
      const under = this.git.files.filter((f) => {
        if (base && !f.path.startsWith(base + "/")) return false;
        const rel = base ? f.path.slice(base.length + 1) : f.path;
        return rel.split("/").length <= depth && (o.includeHidden || !rel.split("/").some((s) => s.startsWith(".")));
      });
      const offset = o.offset ?? 0;
      const limit = o.limit ?? 500;
      const entries = under.slice(offset, offset + limit);
      return { path: base || ".", depth, total: under.length, offset, entries, next_offset: offset + entries.length < under.length ? offset + entries.length : null, capped: false };
    });
  }
  grep(pattern: string, o: GrepOptions = {}) {
    return this.call("grep", [pattern, o], () => {
      this.needs("grep");
      const flags = o.ignoreCase ? "i" : "";
      const re = o.fixed ? null : new RegExp(pattern, flags);
      const hit = (l: string) => (re ? re.test(l) : o.ignoreCase ? l.toLowerCase().includes(pattern.toLowerCase()) : l.includes(pattern));
      const matches: { path: string; line: number; text: string }[] = [];
      for (const [path, text] of Object.entries(this.git.contents)) {
        if (o.path && !path.startsWith(o.path)) continue;
        text.split("\n").forEach((l, i) => {
          if (hit(l)) matches.push({ path, line: i + 1, text: l });
        });
      }
      const max = o.max ?? 200;
      return { pattern, path: o.path ?? ".", matches: matches.slice(0, max), truncated: matches.length > max };
    });
  }
  gitStatus() {
    return this.call("gitStatus", [], () => (this.needs("git_status"), this.git.status));
  }
  gitLog(n = 20, offset = 0, path?: string) {
    return this.call("gitLog", [n, offset, path], () => {
      this.needs("git_log");
      const commits = this.git.log.slice(offset, offset + n);
      return { offset, commits, next_offset: offset + commits.length < this.git.log.length ? offset + commits.length : null };
    });
  }
  gitBranches(remotes?: boolean) {
    return this.call("gitBranches", [remotes], () => {
      this.needs("git_branches");
      const b = this.git.branches;
      return { current: b.current, branches: b.branches.filter((x) => remotes || !x.remote) };
    });
  }
  gitDiff(o: GitDiffOptions = {}) {
    return this.call("gitDiff", [o], () => {
      this.needs("git_diff");
      const against = o.against ?? "head";
      const files = this.git.diffs[against].filter((f) => !o.path || f.path.startsWith(o.path));
      return v48.diffPage(files, against, o.offset ?? 0);
    });
  }
  private gitChanged(): void {
    const st = this.git.status;
    const staged = new Set(st.staged.map((c) => c.path));
    const all = this.git.diffs.head;
    this.git.diffs.staged = all.filter((f) => staged.has(f.path));
    this.git.diffs.unstaged = all.filter((f) => !staged.has(f.path) && st.unstaged.some((c) => c.path === f.path));
  }
  gitStage(paths: string[]) {
    return this.call("gitStage", [paths], () => {
      this.needs("git_stage");
      const st = this.git.status;
      for (const p of paths) {
        const c = st.unstaged.find((x) => x.path === p);
        if (c) {
          st.unstaged = st.unstaged.filter((x) => x !== c);
          st.staged.push(c);
        } else if (st.untracked.includes(p)) {
          st.untracked = st.untracked.filter((x) => x !== p);
          st.staged.push({ path: p, status: "added" });
        }
      }
      this.gitChanged();
      return { staged: paths } as unknown;
    });
  }
  gitUnstage(paths: string[]) {
    return this.call("gitUnstage", [paths], () => {
      this.needs("git_unstage");
      const st = this.git.status;
      for (const p of paths) {
        const c = st.staged.find((x) => x.path === p);
        if (!c) continue;
        st.staged = st.staged.filter((x) => x !== c);
        if (c.status === "added") st.untracked.push(p);
        else st.unstaged.push(c);
      }
      this.gitChanged();
      return { unstaged: paths } as unknown;
    });
  }
  gitCommit(message: string) {
    return this.call("gitCommit", [message], () => {
      this.needs("git_commit");
      const st = this.git.status;
      if (st.staged.length === 0) throw new Error("nothing to commit (stage changes first)");
      const short = (0x1000000 + this.git.log.length * 7919).toString(16).slice(-7);
      const commit = short + "0".repeat(33);
      this.git.log.unshift({ commit, short, author: "me", date: new Date().toISOString(), parents: [this.git.log[0]?.commit ?? ""], subject: message.split("\n")[0] });
      const done = new Set(st.staged.map((c) => c.path));
      st.staged = [];
      st.commit = commit;
      st.ahead += 1;
      this.git.diffs.head = this.git.diffs.head.filter((f) => !done.has(f.path));
      this.gitChanged();
      return { commit, short } as unknown;
    });
  }
  gitBranchSwitch(branch: string, create?: boolean) {
    return this.call("gitBranchSwitch", [branch, create], () => {
      this.needs("git_branch_switch");
      const st = this.git.status;
      if (st.staged.length + st.unstaged.length > 0) throw new Error("the working tree has changes: commit or stash them first");
      const b = this.git.branches;
      let target = b.branches.find((x) => x.name === branch && !x.remote);
      if (!target) {
        if (!create) throw new Error(`no branch ${branch}`);
        target = { name: branch, remote: false, current: false, commit: st.commit?.slice(0, 7) ?? null, ahead: 0, behind: 0 };
        b.branches.push(target);
      }
      for (const x of b.branches) x.current = x === target;
      b.current = branch;
      st.branch = branch;
      return { branch } as unknown;
    });
  }
  reviewList() {
    return this.call("reviewList", [], () => (this.needs("review_list"), this.data.reviewQueue ?? v48.reviewQueueOf(this.data.board)));
  }
  gateLog(task: string, maxBytes?: number): Promise<GateLog> {
    return this.call("gateLog", [task, maxBytes], (): GateLog => {
      this.needs("gate_log");
      const text = this.data.gateLogs?.[task];
      if (text === undefined) throw new Error(`no gate log for task ${task}`);
      const cut = maxBytes && text.length > maxBytes ? text.slice(text.length - maxBytes) : text;
      return { task, path: `.jonggrang/gate/${task}.log`, bytes: text.length, truncated: cut.length < text.length, text: cut };
    });
  }
  hostInfo() {
    return this.call("hostInfo", [], () => {
      this.online();
      this.needs("host_info");
      const h = v48.hostInfoOf(this.state.machine ?? "devbox", this.state.mode);
      return this.tools.includes("harness_status") ? { ...h, version: "0.50.0", path: "/usr/local/bin/jonggrang", harnesses: this.harnesses.map((x) => x.harness) } : h;
    });
  }
  taskLedger() {
    return this.call("taskLedger", [], () => {
      this.online();
      this.needs("events_history");
      return (this.data.taskLedger ?? []).map((t) => ({ ...t }));
    });
  }
  pendingConfirms() {
    return this.call("pendingConfirms", [], () => {
      this.online();
      this.needs("events_history");
      const now = Date.now();
      return (this.data.confirms ?? []).filter((c) => c.secs == null || c.at_ms == null || c.at_ms + c.secs * 1000 > now);
    });
  }
  sessionList = [{ name: "main", running: true, default: true }];
  sessionCreate(name: string) {
    return this.call("sessionCreate", [name], () => {
      this.needs("session_create");
      if (this.sessionList.some((x) => x.name === name)) throw new Error(`session ${name} exists`);
      this.sessionList.push({ name, running: true, default: false });
      return { session: name } as unknown;
    });
  }
  sessionRename(session: string, name: string) {
    return this.call("sessionRename", [session, name], () => {
      this.needs("session_rename");
      const x = this.sessionList.find((s) => s.name === session);
      if (!x) throw new Error(`no session ${session}`);
      x.name = name;
      return "(ok)" as unknown;
    });
  }
  sessionKill(session: string, deleteState?: boolean) {
    return this.call("sessionKill", [session, deleteState], () => {
      this.needs("session_kill");
      const x = this.sessionList.find((s) => s.name === session);
      if (!x) throw new Error(`no session ${session}`);
      if (deleteState) this.sessionList = this.sessionList.filter((s) => s !== x);
      else x.running = false;
      return "(ok)" as unknown;
    });
  }
  /** Mock pairing: connecting → waiting_for_approval → approved, a step every `pairStepMs`.
   * Code `bad` is denied, `old` expires. */
  pairStepMs = 5;
  pairWithProgress(how: PairRequest, onStep: (s: PairStep) => void): PairHandle {
    this.calls.push(["pairWithProgress", [how]]);
    let cancelled = false;
    let wake: (() => void) | null = null;
    const wait = () =>
      new Promise<void>((r) => {
        wake = r;
        setTimeout(r, this.pairStepMs);
      });
    const done = (async () => {
      const code = "code" in how ? how.code : "";
      const steps: PairStep[] = [{ step: "connecting" }, { step: "waiting_for_approval" }];
      for (const s of steps) {
        if (cancelled) throw new Error("cancelled");
        onStep(s);
        await wait();
      }
      if (cancelled) throw new Error("cancelled");
      if (code === "bad") {
        onStep({ step: "denied", reason: "wrong or used code" });
        throw new Error("pairing refused: wrong or used code");
      }
      if (code === "old") {
        onStep({ step: "expired", reason: "the code expired" });
        throw new Error("pairing expired: the code expired");
      }
      onStep({ step: "approved" });
      const transport = "addr" in how ? "lite" : "iroh";
      const name = how.name ?? ("uri" in how ? (this.inspectUri(how.uri).name ?? undefined) : undefined);
      return clone(this.addMachine(name, transport));
    })();
    return {
      done: handled(done),
      cancel: () => {
        cancelled = true;
        wake?.();
      },
    };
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

/** Tools the mock host lists (a 0.48 host in full mode). */
export const MOCK_TOOLS = [
  "team_status", "task_list", "task_get", "task_add", "task_cancel", "task_retry", "agent_add", "agent_stop",
  "agent_restart", "agent_prompt", "review_approve", "review_reject", "review_list", "workspace_list", "tab_list",
  "pane_list", "pane_read", "pane_send", "pane_keys", "pane_zoom", "pane_focus", "pane_split", "pane_close", "tab_create", "tab_focus", "workspace_focus",
  "layout_apply", "layout_get", "split_resize", "tab_rename", "tab_move", "mark_seen", "files_read", "files_list",
  "grep", "diff", "git_status", "git_log", "git_branches", "git_diff", "git_stage", "git_unstage", "git_commit",
  "git_branch_switch", "host_info", "session_list", "session_create", "session_rename", "session_kill",
  "memory_search", "memory_get", "report", "events_wait", "events_history", "gate_log",
];

/** Tools a 0.50 host adds (MockBackend.v50). */
export const MOCK_TOOLS_050 = ["agent_transcript", "agent_prompt_list", "agent_prompt_cancel", "agent_prompt_send_now", "agent_interrupt", "harness_status"];

/** Tools a 0.52 host adds (MockBackend.v52). */
export const MOCK_TOOLS_052 = ["lease_requests", "lease_release", "lease_keep"];

/** Tools a 0.53 host adds (MockBackend.v53). */
export const MOCK_TOOLS_053 = ["pane_open_shell", "pane_write", "pane_resize", "ping"];

const MOCK_KEY_NAMES = [
  "enter", "esc", "tab", "backspace", "space", "up", "down", "left", "right", "menu", "plus", "minus", "comma",
  "period", "slash", "backslash", "quote", "double_quote", "semicolon", "colon", "percent", "ampersand", "backtick",
];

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
    case "pane_change":
      return `pane.${e.what}`;
    case "layout":
      return String(e.raw?.kind ?? "layout.changed");
    case "host":
      return `host.${e.what}`;
    case "agent_state":
      return "agent.state";
    case "agent_prompt":
      return "agent.prompt";
    case "agent_transcript":
      return "agent.transcript";
    default:
      return `${e.type}.${e.action}`;
  }
}

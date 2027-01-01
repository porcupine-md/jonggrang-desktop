// Mock data shaped like a real local jonggrang (probed 2027-01-01): many projects over
// several candi sessions, workspace ids repeating across sessions, pane / agent / workspace
// `project` as PATHS (a plain pane's is its cwd, here a parent dir that is a project too),
// team_status refused without a project, and agents in one project only. For regression tests.
import { MockBackend, mockData } from "./mock";
import { layoutOf } from "./mock-data/v048";
import type { Agent, Board, Pane, Project, Workspace } from "./types";

const H = "/home/u";

export const REAL_PROJECTS: Project[] = [
  { name: "core", path: `${H}/KOKO/core`, running: true, status: "running", session: "main", workspace: "w1", last_used: 1798766278 },
  { name: "research", path: `${H}/research`, running: true, status: "running", session: "main", workspace: "w2", last_used: 1798765942 },
  { name: "desktop", path: `${H}/KOKO/desktop`, running: true, status: "running", session: "main", workspace: "w5", last_used: 1798763905 },
  { name: "pkgs", path: `${H}/IGN/pkgs`, running: true, status: "running", session: "ign", workspace: "w3", last_used: 1798738487 },
  { name: "lapis", path: `${H}/IGN/lapis`, running: true, status: "running", session: "ign", workspace: "w2", last_used: 1798614159 },
  { name: "demo", path: `${H}/demo`, running: false, status: "stopped", last_used: 1798000000 },
  { name: "feat-test", path: `${H}/a/feat-test`, running: false, status: "stopped" },
  { name: "feat-test", path: `${H}/b/feat-test`, running: false, status: "stopped" },
  // A stale record on the same workspace as desktop (its path is desktop's parent).
  { name: "KOKO", path: `${H}/KOKO`, running: true, status: "running", session: "main", workspace: "w5", last_used: 1798333789 },
];

const agent = (name: string, role: string, status: string, project: string): Agent => ({ id: name, name, role, status, harness: "claude", project }) as Agent;

/** team_status of each running project (desktop has 3 live agents and a gone one; core has 2). */
export function realBoards(): Record<string, Board> {
  const d = `${H}/KOKO/desktop`;
  return {
    desktop: {
      project: d,
      tasks: [{ id: "bugs", title: "Real-host bugs", status: "running", assignee: "worker-1" }],
      agents: [agent("lead", "lead", "idle", d), agent("worker-1", "worker", "working", d), agent("worker-2", "worker", "working", d), agent("reviewer-2", "reviewer", "gone", d)],
      leases: [],
    } as unknown as Board,
    core: { project: `${H}/KOKO/core`, tasks: [], agents: [agent("lead", "lead", "idle", `${H}/KOKO/core`), agent("worker-1", "worker", "done", `${H}/KOKO/core`)], leases: [] } as unknown as Board,
    research: { project: `${H}/research`, tasks: [], agents: [], leases: [] } as unknown as Board,
    pkgs: { project: `${H}/IGN/pkgs`, tasks: [], agents: [], leases: [] } as unknown as Board,
    lapis: { project: `${H}/IGN/lapis`, tasks: [], agents: [], leases: [] } as unknown as Board,
    KOKO: { project: `${H}/KOKO`, tasks: [], agents: [], leases: [] } as unknown as Board,
  };
}

/** Panes of session `main`: desktop's agents (pane.project is the cwd `/home/u/KOKO`), its shells, core's agents. */
export function realPanes(): Pane[] {
  const d = `${H}/KOKO/desktop`;
  const c = `${H}/KOKO/core`;
  const ag = (id: string, ws: string, name: string, project: string, cwd: string): Pane => ({
    id,
    workspace: ws,
    tab: `${ws}:t1`,
    title: `${name} · claude`,
    focused: false,
    kind: "agent",
    project: cwd,
    agent: { name, role: name === "lead" ? "lead" : "worker", status: "idle", project },
  });
  const sh = (id: string, ws: string, cwd: string): Pane => ({ id, workspace: ws, tab: `${ws}:t9`, title: "zsh", focused: false, kind: "shell", project: cwd });
  return [
    ag("w5:p1", "w5", "lead", d, `${H}/KOKO`),
    ag("w5:p2", "w5", "worker-1", d, `${H}/KOKO`),
    ag("w5:p3", "w5", "worker-2", d, `${H}/KOKO`),
    sh("w5:p4", "w5", `${H}/KOKO`),
    ag("w1:p1", "w1", "lead", c, c),
    ag("w1:p2", "w1", "worker-1", c, c),
    sh("w1:p3", "w1", c),
    sh("w2:p1", "w2", `${H}/research`),
  ];
}

/** A mock host like the real one; connect it with no project. */
export function realHostBackend(): MockBackend {
  const data = mockData();
  const boards = realBoards();
  data.projects = { session: "main", projects: REAL_PROJECTS.map((p) => ({ ...p })) };
  data.board = boards.desktop;
  data.panes = realPanes();
  data.tabs = [];
  data.workspaces = [
    { id: "w1", number: 1, label: "jonggrang:core", focused: false, project: `${H}/KOKO/core` },
    { id: "w2", number: 2, label: "jonggrang:research", focused: false, project: `${H}/research` },
    { id: "w5", number: 5, label: "jonggrang:desktop", focused: true, project: `${H}/KOKO` },
  ];
  const m = new MockBackend(data);
  m.ambiguousProject = true;
  m.projectBoards = boards;
  return m;
}

/**
 * A host with two candi sessions, reached over ssh (so the connection can move between them):
 * `desktop` runs in `main` and `lapis` in `ign`, each on workspace `w1` with a pane `w1:p1` named
 * `lead` (ids and names repeat across sessions). pane_list / workspace_list answer for the session
 * the machine is scoped to, like a real operator (0.50).
 *
 * `crossSession` makes it a 0.51 host: pane_list {all_sessions} lists both sessions (the own one's
 * ids bare, the other's qualified, each with `session` and `qualified_id`), agentFeatures says
 * `pane_sessions`, team_status agents carry their bare `pane`, and paneRead / paneKeys take either
 * id form (a bare id is the own session's).
 */
export class TwoSessionHost extends MockBackend {
  /** Panes and workspaces by session. */
  bySession: Record<string, { panes: Pane[]; workspaces: Workspace[] }>;
  readonly crossSession: boolean;

  constructor(crossSession = false) {
    const data = mockData();
    const boards = realBoards();
    const lapis = `${H}/IGN/lapis`;
    const d = `${H}/KOKO/desktop`;
    data.projects = {
      session: "main",
      projects: [
        { name: "desktop", path: d, running: true, status: "running", session: "main", workspace: "w1", last_used: 2 },
        { name: "lapis", path: lapis, running: true, status: "running", session: "ign", workspace: "w1", last_used: 1 },
      ],
    };
    data.machines = [{ ...data.machines[0], transport: "ssh", kind: "ssh", target: "me@box", store: "app", session: null }];
    data.board = boards.desktop;
    data.tabs = [];
    super(data);
    this.crossSession = crossSession;
    this.ambiguousProject = true;
    this.projectBoards = {
      desktop: boards.desktop,
      lapis: { project: lapis, tasks: [], agents: [{ ...agent("lead", "lead", "working", lapis), pane: "w1:p1" }], leases: [] } as unknown as Board,
    };
    if (crossSession) {
      const b = this.projectBoards.desktop as unknown as { agents: Agent[] };
      b.agents = b.agents.map((a) => (a.name === "lead" ? ({ ...a, pane: "w1:p1" } as Agent) : a));
      this.data.paneText = { "main/w1:p1": "desktop lead screen", "ign/w1:p1": "lapis lead screen" };
    }
    const pane = (name: string, project: string): Pane => ({
      id: "w1:p1",
      workspace: "w1",
      tab: "w1:t1",
      title: `${name} · claude`,
      focused: true,
      kind: "agent",
      project,
      agent: { name, role: "lead", status: "working", project },
    });
    this.bySession = {
      main: { panes: [pane("lead", d)], workspaces: [{ id: "w1", number: 1, label: "jonggrang:desktop", focused: true, project: d }] },
      ign: { panes: [pane("lead", lapis)], workspaces: [{ id: "w1", number: 1, label: "jonggrang:lapis", focused: true, project: lapis }] },
    };
  }

  teamStatus() {
    const ref = this.connState().project;
    const p = this.data.projects.projects.find((x) => x.path === ref || x.name === ref);
    if (p && this.projectBoards[p.name]) this.data.board = this.projectBoards[p.name];
    return super.teamStatus();
  }
  private own(): string {
    return this.data.projects.session ?? "main";
  }
  private slice() {
    return this.bySession[this.own()] ?? { panes: [], workspaces: [] };
  }
  /** A pane id as a 0.51 host resolves it: qualified, or bare in the own session. */
  private qualify(id: string): string {
    return id.includes("/") ? id : `${this.own()}/${id}`;
  }
  panes() {
    if (!this.crossSession) {
      this.data.panes = this.slice().panes;
      return super.panes();
    }
    const own = this.own();
    const order = [own, ...Object.keys(this.bySession).filter((s) => s !== own)];
    this.data.panes = order.flatMap((s) =>
      this.bySession[s].panes.map((p) => ({ ...p, session: s, qualified_id: `${s}/${p.id}`, id: s === own ? p.id : `${s}/${p.id}` })),
    );
    return super.panes();
  }
  agentFeatures() {
    return super.agentFeatures().then((f) => ({ ...f, pane_sessions: this.crossSession }));
  }
  paneRead(pane: string, lines?: number, screen?: boolean) {
    return super.paneRead(this.crossSession ? this.qualify(pane) : pane, lines, screen);
  }
  /** The own session's bare id of a qualified one (the mock's layouts keep bare ids, as the host's do). */
  private bare(id: string): string {
    const own = `${this.own()}/`;
    return this.crossSession && id.startsWith(own) ? id.slice(own.length) : id;
  }
  /** A host's layout covers the own session only, with bare ids. */
  layoutGet(tab: string) {
    const t = this.data.tabs.find((x) => x.id === tab || x.label === tab);
    if (t && !this.layouts[t.id]) this.layouts[t.id] = layoutOf(t, this.slice().panes);
    return super.layoutGet(tab);
  }
  splitResize(pane: string, ratio?: number, delta?: number) {
    const b = this.bare(pane);
    const t = this.slice().panes.find((p) => p.id === b)?.tab;
    if (t) void this.layoutGet(t);
    return super.splitResize(b, ratio, delta);
  }
  workspaces() {
    this.data.workspaces = this.slice().workspaces;
    return super.workspaces();
  }
}

// Mock data shaped like a real local jonggrang (probed 2027-01-01): many projects over
// several candi sessions, workspace ids repeating across sessions, pane / agent / workspace
// `project` as PATHS (a plain pane's is its cwd, here a parent dir that is a project too),
// team_status refused without a project, and agents in one project only. For regression tests.
import { MockBackend, mockData } from "./mock";
import type { Agent, Board, Pane, Project } from "./types";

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

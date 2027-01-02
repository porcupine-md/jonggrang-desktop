// Which project a pane, workspace or tab belongs to, as a real host reports it.
//
// On a real host (jonggrang 0.48, local) `pane.project`, `pane.agent.project` and
// `workspace.project` are PATHS, not names, and `pane.project` can be a parent
// directory (the pane's cwd) while `agent.project` is right. Workspace ids repeat
// across candi sessions (`w1` in several), so projects_list's `workspace` only
// counts when its `session` is the one this connection lists.
import type { Agent, Pane, Project } from "./types";

/** The message (or code) a host sends when a project-scoped call has no project in scope. */
export function isProjectAmbiguous(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return m.includes("project_ambiguous") || m.includes("pass project");
}

/** The project whose name or path is `ref` (a path also matches a trailing `/`). */
export function findProject(projects: Project[], ref: string | null | undefined): Project | null {
  if (!ref) return null;
  const r = ref.replace(/\/+$/, "");
  return projects.find((p) => p.path === r || p.path.replace(/\/+$/, "") === r) ?? projects.find((p) => p.name === r) ?? null;
}

/** The workspace of `project` in the connection's session (null when it runs in another session or not at all). */
export function projectWorkspace(project: Project | null | undefined, session: string | null | undefined): string | null {
  if (!project || !project.workspace) return null;
  if (session && project.session && project.session !== session) return null;
  return project.workspace;
}

/** A pane id qualified with `session` (`<session>/<pane>`, 0.51); an id already qualified, or no
 * session, is returned as it is. */
export function qualifyPane(id: string, session: string | null | undefined): string {
  return !session || id.includes("/") ? id : `${session}/${id}`;
}

/** The project a pane belongs to: its agent's project first, then its own, then its workspace's
 * (in the pane's own session on a 0.51 host, else the connection's `session`). */
export function projectOfPane(projects: Project[], pane: Pane, session?: string | null): Project | null {
  session = pane.session ?? session;
  const agentProject = findProject(projects, pane.agent?.project);
  if (agentProject) return agentProject;
  const own = findProject(projects, pane.project);
  // A plain pane's `project` is its cwd (it can be a parent dir that is a project too): its
  // workspace says better. Two projects on one workspace (a stale record): the latest used owns it.
  const owners = pane.workspace ? projects.filter((p) => projectWorkspace(p, session) === pane.workspace) : [];
  if (owners.length === 0) return own;
  return [...owners].sort((a, b) => (b.last_used ?? 0) - (a.last_used ?? 0))[0];
}

/** Whether `pane` belongs to the project named `name`. */
export function paneInProject(projects: Project[], pane: Pane, name: string, session?: string | null): boolean {
  return projectOfPane(projects, pane, session)?.name === name;
}

/** Agents that count as the team's: not gone. */
export const liveAgents = (agents: Agent[]): Agent[] => agents.filter((a) => (a.status ?? "") !== "gone");

/** A project's team as team_status {project} reported it (Machines counts before the project is opened). */
export interface ProjectTeam {
  agents: Agent[];
  /** Epoch ms of the read. */
  at: number;
}

/** The name New shell gives its pane (0.54 `name`): `shell N`, N one more than the highest `shell N`
 * among the panes' names and titles (so a closed shell's number is not reused while a later one
 * still shows), from 1. */
export function nextShellName(panes: readonly { name?: string | null; title?: string | null }[]): string {
  let n = 0;
  for (const p of panes) {
    for (const t of [p.name, p.title]) {
      const m = /^shell (\d+)$/.exec(t?.trim() ?? "");
      if (m) n = Math.max(n, Number(m[1]));
    }
  }
  return `shell ${n + 1}`;
}

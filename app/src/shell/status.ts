// Store data → what the shell chrome shows (status glyphs, counts, breakpoints).
import { findProject, paneInProject, projectWorkspace, type Agent, type Pane, type Project, type Store, type Tab } from "../store";
import { agentStatus, resolveAgentStatus, type AgentStatus } from "../ui";
import type { LayoutClass } from "../screens";

/** Window width → layout class (docs/design/README.md §2). */
export function layoutFor(width: number): LayoutClass {
  if (width < 640) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

export { agentStatus, resolveAgentStatus };

/** The inspector docks beside the main view from 1280pt; below it is an overlay. */
export const INSPECTOR_DOCK_MIN = 1280;


export const needsYou = (s: AgentStatus) => s === "blocked" || s === "needs-you" || s === "error";

/** Sidebar sort: needs you (and failed) first, then by name. Only that, so rows do not jump as agents go
 * working / done / idle. */
const rank = (s: AgentStatus) => (needsYou(s) ? 0 : 1);

/** The agents of the connected project, with their status and pane. */
export interface AgentEntry {
  name: string;
  status: AgentStatus;
  role?: string | null;
  pane?: Pane;
  agent: Agent;
}

export function agentEntries(store: Store): AgentEntry[] {
  const panes = store.panes();
  return store
    .agents()
    .map((a) => {
      const pane = panes.find((p) => p.agent?.name === a.name);
      return { name: a.name, status: resolveAgentStatus(pane, a.status), role: a.role, pane, agent: a };
    })
    .sort((x, y) => rank(x.status) - rank(y.status) || x.name.localeCompare(y.name));
}

/** Toolbar pills: working / needs you / awaiting approval. */
export function counts(store: Store): { working: number; needs: number; approval: number } {
  const list = agentEntries(store);
  return {
    working: list.filter((a) => a.status === "working").length,
    needs: list.filter((a) => needsYou(a.status)).length,
    approval: store.reviews().length,
  };
}

/** Plain shell panes (no agent) of the open project only. A host that lists no projects: all of them. */
export function shellPanes(store: Store): Pane[] {
  const shells = store.panes().filter((p) => !p.agent && p.kind !== "board");
  const projects = store.projects();
  if (projects.length === 0) return shells;
  const name = currentProjectName(store);
  if (!name) return [];
  return shells.filter((p) => paneInProject(projects, p, name, store.session()));
}

/** The open project's record (by path first: names can repeat), or null. */
export function currentProjectRecord(store: Store): Project | null {
  const name = currentProjectName(store);
  if (!name) return null;
  const board = store.board()?.project;
  const byBoard = findProject(store.projects(), board);
  return byBoard?.name === name ? byBoard : findProject(store.projects(), name);
}

/**
 * The candi tabs of the open project's workspace in this connection's session; none when no
 * project is open or it runs in another session. A host whose projects_list gives no workspace:
 * the workspaces whose own `project` names this project.
 */
export function projectHostTabs(store: Store): Tab[] {
  const project = currentProjectRecord(store);
  if (!project) return [];
  const projects = store.projects();
  let ws: Set<string>;
  if (project.workspace) {
    const w = projectWorkspace(project, store.session());
    ws = new Set(w ? [w] : []);
  } else {
    ws = new Set(store.workspaces().filter((w) => findProject(projects, w.project) === project).map((w) => w.id));
  }
  return store.tabs().filter((t) => !!t.workspace && ws.has(t.workspace));
}

/** Live agents of `project` for the sidebar and Machines: its last team read, else its agent panes. */
export function projectAgents(store: Store, name: string): number {
  const n = store.projectAgentCount(name);
  if (n !== null) return n;
  const projects = store.projects();
  return store.panes().filter((p) => p.kind === "agent" && paneInProject(projects, p, name, store.session())).length;
}

/** The project the store's board belongs to (the connection's, else the board's path). */
export function currentProjectName(store: Store): string | null {
  const explicit = store.currentProject() ?? store.conn().project;
  if (explicit) return explicit;
  const path = store.board()?.project;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? null;
}

/** Status bar counts in the v3 states (needs you = blocked/needs-you; failed = error). */
export function v3Counts(store: Store): { working: number; done: number; failed: number; needs: number } {
  const list = agentEntries(store);
  return {
    working: list.filter((a) => a.status === "working").length,
    done: list.filter((a) => a.status === "done").length,
    failed: list.filter((a) => a.status === "error").length,
    needs: list.filter((a) => a.status === "blocked" || a.status === "needs-you").length,
  };
}

/** The harness of an agent (team_status `harness`, else `kind`). */
export function harnessOf(a: Agent): string | null {
  const h = typeof a.harness === "string" && a.harness ? a.harness : a.kind;
  return h ?? null;
}

/** The title of the agent's current task (team_status `task` id → board task), else null. */
export function agentTaskTitle(store: Store, a: Agent): string | null {
  const id = typeof a.task === "string" ? a.task : null;
  if (!id) return null;
  const t = store.tasks().find((x) => x.id === id);
  return t?.title ?? id;
}

/** team_status `last_seen` → epoch ms. The host sends Unix seconds; a value already in ms passes through. */
export function lastSeenMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v < 1e12 ? v * 1000 : v;
}

/** `4m`, `2h` since the agent was last seen (team_status `last_seen`, Unix seconds); "" when unknown. */
export function agentAge(a: Agent, now = Date.now()): string {
  const since = lastSeenMs(a.last_seen);
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 30) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** The connected project's branch, when git_status has been read. */
export function currentBranch(store: Store): string | null {
  const g = store.gitStatus() as { branch?: string | null; detached?: boolean } | null;
  if (!g || g.detached) return null;
  return g.branch ?? null;
}

// ---------------------------------------------------------------- sidebar (v5 §12)

/**
 * Shortens a path in the middle so it fits `max` characters: `~/code/very/long/app` →
 * `~/code/…/app`. The first segment and the last one stay; the branch after it stays visible.
 */
export function middleTruncate(path: string, max = 28): string {
  if (path.length <= max) return path;
  const parts = path.split("/");
  const last = parts[parts.length - 1] ?? "";
  if (parts.length < 3) return `…${path.slice(path.length - (max - 1))}`;
  let head = parts[0];
  for (let i = 1; i < parts.length - 1; i++) {
    const next = `${head}/${parts[i]}`;
    if (next.length + last.length + 3 > max) break;
    head = next;
  }
  const out = `${head}/…/${last}`;
  return out.length <= max ? out : `…/${last.slice(Math.max(0, last.length - (max - 2)))}`;
}

/** The task a non-worker row names after its role: a reviewer's task under review (review_list),
 * else the agent's own task. A finished task (done, approval) is not named (v6 F8: the row kept
 * "tally-cli" after it was done). */
export function roleTask(store: Pick<Store, "reviewQueue"> & Partial<Pick<Store, "tasks">>, name: string, role: string | null, own: string | null): string | null {
  const st = own ? store.tasks?.().find((t) => t.id === own)?.status : undefined;
  if (st === "done" || st === "approval") own = null;
  if (own || role !== "reviewer") return own;
  const q = store.reviewQueue();
  const r = q?.reviewers.find((x) => x.name === name);
  if (r?.task) return r.task;
  return q?.approvals.find((a) => a.lanes.some((l) => l.reviewer === name && !l.approved))?.task ?? null;
}

/** What an agent row says when there is no activity line: by state, then by role. */
export function idleActivity(state: string, role: string | null, task: { id: string } | null): string {
  if (state === "blocked") return task ? `Blocked · ${task.id}` : "Blocked";
  if (state === "done") return task ? `${task.id} done` : "Done";
  if (state === "working") return "Working";
  if (state === "failed") return task ? `Failed · ${task.id}` : "Failed";
  if (state === "needs-you") return "Needs you";
  if (task) return "Idle";
  if (role === "reviewer") return "Waiting for a review";
  if (role === "lead") return "Waiting for you";
  return "Idle · no task"; // spec §8
}

/** Attention items of one agent that need the user (the row's red count; done items excluded). */
export function agentAttention(items: readonly { agent: string | null; section: string }[], name: string): number {
  return items.filter((x) => x.agent === name && x.section !== "done").length;
}

/** The footer's transport and latency: `local socket · 2 ms`, `iroh · 24 ms`, `ssh`. */
export function transportDetail(kind: string | null | undefined, latencyMs: number | null): string | null {
  const name = kind === "local" ? "local socket" : kind === "iroh" ? "iroh" : kind === "ssh" ? "ssh" : kind === "lite" ? "LAN" : null;
  const ms = latencyMs != null ? `${Math.max(1, Math.round(latencyMs))} ms` : null;
  return [name, ms].filter(Boolean).join(" · ") || null;
}

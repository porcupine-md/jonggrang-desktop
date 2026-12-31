// Store data → what the shell chrome shows (status glyphs, counts, breakpoints).
import type { Agent, Pane, Store } from "../store";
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

/** Sidebar sort: needs you > working > done > idle > unknown, then by name. */
const ORDER: Record<AgentStatus, number> = { blocked: 0, "needs-you": 0, error: 0, working: 1, done: 2, idle: 3, unknown: 4 };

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
    .sort((x, y) => ORDER[x.status] - ORDER[y.status] || x.name.localeCompare(y.name));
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

/** Plain shell panes of the connected project (no agent). */
export function shellPanes(store: Store): Pane[] {
  return store.panes().filter((p) => !p.agent && p.kind !== "board");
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

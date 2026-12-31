// Store data → what the shell chrome shows (status glyphs, counts, breakpoints).
import type { Agent, Pane, Store } from "../store";
import type { AgentStatus } from "../ui";
import type { LayoutClass } from "../screens";

/** Window width → layout class (docs/design/README.md §2). */
export function layoutFor(width: number): LayoutClass {
  if (width < 640) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

/** The inspector docks beside the main view from 1280pt; below it is an overlay. */
export const INSPECTOR_DOCK_MIN = 1280;

/** A host status string (team_status agent or pane agent) → the UI table's status. */
export function agentStatus(status?: string | null): AgentStatus {
  switch ((status ?? "").toLowerCase()) {
    case "working":
    case "running":
    case "busy":
      return "working";
    case "blocked":
    case "permission":
    case "question":
    case "waiting":
      return "blocked";
    case "needs-you":
    case "needs_you":
      return "needs-you";
    case "done":
    case "finished":
      return "done";
    case "error":
    case "failed":
      return "error";
    case "idle":
    case "stopped":
      return "idle";
    default:
      return "unknown";
  }
}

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
      return { name: a.name, status: agentStatus(pane?.agent?.status ?? a.status), role: a.role, pane, agent: a };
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

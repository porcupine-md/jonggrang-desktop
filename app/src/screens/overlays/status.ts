// Agent and pane lookups the overlays need. Screens may not import src/shell,
// so this mirrors the status mapping of src/shell/status.ts (keep in step).
import type { Pane, Store } from "../../store";
import type { AgentStatus } from "../../ui";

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

export interface AgentRow {
  name: string;
  status: AgentStatus;
  role?: string | null;
  kind?: string | null;
  pane?: Pane;
}

/** The connected project's agents with their pane and status. */
export function agentRows(store: Store): AgentRow[] {
  const panes = store.panes();
  return store.agents().map((a) => {
    const pane = panes.find((p) => p.agent?.name === a.name);
    return { name: a.name, status: agentStatus(pane?.agent?.status ?? a.status), role: a.role, kind: a.kind, pane };
  });
}

/** Plain shell panes (no agent). */
export function shellPanes(store: Store): Pane[] {
  return store.panes().filter((p) => !p.agent && p.kind !== "board");
}

/** The connected project's name: currentProject(), else the project whose path the board names. */
export function projectName(store: Store): string | null {
  const cur = store.currentProject();
  if (cur) return cur;
  const path = store.board()?.project;
  if (!path) return null;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? null;
}

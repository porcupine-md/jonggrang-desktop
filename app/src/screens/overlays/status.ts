// Agent and pane lookups the overlays need. Status mapping is the shared
// resolveAgentStatus(pane, team) from src/ui (screens may not import src/shell):
// it reads the host's program_status and unseen flag off the pane.
import type { Pane, Store } from "../../store";
import { resolveAgentStatus, type AgentStatus } from "../../ui";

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
    return { name: a.name, status: resolveAgentStatus(pane, a.status), role: a.role, kind: a.kind, pane };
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

// Agent and pane lookups the overlays need. Status mapping is the shared
// resolveAgentStatus(pane, team) from src/ui (screens may not import src/shell):
// it reads the host's program_status and unseen flag off the pane.
import type { Pane, Project, Store } from "../../store";
import type { ShellApi } from "../types";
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

/** The open project's plain shell panes (no agent, no board), never another project's: a host
 * serves several projects' sessions (checked on a real host: the palette listed another
 * project's panes). A host with no project list: every shell pane. */
export function shellPanes(store: Store): Pane[] {
  const list = store.projects().length === 0 ? store.panes().filter((p) => p.kind !== "board") : store.projectPanes();
  return list.filter((p) => !p.agent);
}

/** candi's pane number (`w1:p7` → 7): the order shells were opened in. */
const paneNumber = (id: string): number => {
  const m = /p(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

/**
 * What a shell is called: its candi label (0.54 `name`: New shell opens it as "shell N", the user
 * may rename it in candi), so the app and candi agree even after an earlier shell closed. Without
 * one (0.53 host, a shell the user opened in candi): "shell 1", "shell 2" … in the order they were
 * opened (candi's pane number). The terminal title (`user@host: ~/dir`) is the same for every
 * shell in one folder, so it is only the subtitle (`shellSubtitle`).
 */
export function shellName(store: Store, pane: string): string {
  const shells = shellPanes(store);
  const own = shells.find((p) => p.id === pane)?.name?.trim();
  if (own) return own;
  const order = shells
    .map((p) => p.id)
    .sort((a, b) => paneNumber(a) - paneNumber(b) || a.localeCompare(b));
  const i = order.indexOf(pane);
  return i < 0 ? "shell" : `shell ${i + 1}`;
}

/** A shell row's second line: its terminal title, else its folder; null when it says nothing new.
 * On 0.54 a named pane's `title` is its name (pane_list: "the name, else the program's terminal
 * title"), which the row already shows as its first line: then the folder. */
export function shellSubtitle(p: Pane): string | null {
  const t = (p.title ?? "").trim();
  if (t && t !== "shell" && t !== (p.name ?? "").trim()) return t;
  return p.cwd ?? null;
}

/** The connected project's name: currentProject(), else the project whose path the board names. */
export function projectName(store: Store): string | null {
  const cur = store.currentProject();
  if (cur) return cur;
  const path = store.board()?.project;
  if (!path) return null;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? null;
}

/**
 * Opens `p` fully, as the sidebar and the project switcher do: the store scopes to it by its root
 * (names repeat across folders; the sidebar, lastOpened and the agents follow), then its Board.
 * A project that is already open only gets its Board.
 */
export function switchToProject(store: Store, shell: ShellApi, p: Pick<Project, "name" | "path">): void {
  const root = store.projectRoot();
  const trim = (x: string) => x.replace(/\/+$/, "");
  const open = p.path && root && root.startsWith("/") ? trim(p.path) === trim(root) : p.name === store.currentProject();
  if (!open) void store.setProject(p.path || p.name).catch(() => {});
  shell.open({ kind: "view", view: "board", project: p.name }, "pin");
}

// The agent rows of the machines home and the project page (v3): one line per
// agent with its harness, task, last activity, status and age. The current
// project's agents come from team_status (task, harness, last_seen); other
// projects on the connected machine only have their agent panes (pane_list).
import type { Agent, Pane, Project, Store } from "../../store";
import { resolveAgentStatus, type V3Status, v3Status } from "../../ui";
import { paneOf, previewLine, projectName } from "../inbox/model";
import { agentStatusOf } from "./model";

export interface AgentLine {
  name: string;
  /** claude, pi, codex … (empty when unknown). */
  harness: string;
  /** The task title (else its id), or "". */
  task: string;
  /** The last thing the agent did or asked: a host confirm, the pane's status message or last output line. */
  activity: string;
  status: V3Status;
  /** `4m`, `2h`, or "". */
  age: string;
  pane: Pane | null;
}

const optStr = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Unix seconds or epoch ms → epoch ms. */
export function epochMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v < 1e12 ? v * 1000 : v;
}

/** `now`, `4m`, `2h`, `3d`; "" when unknown. */
export function ago(since: number | null, now = Date.now()): string {
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 30) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** The project the board (team_status) belongs to. */
export function boardProject(store: Store): string | null {
  return projectName(store);
}

function activityOf(store: Store, pane: Pane | null, fallback: string): string {
  if (pane) {
    const confirm = store.confirms().find((c) => c.pane === pane.id);
    if (confirm) return `Allow ${confirm.tool}${confirm.why ? `: ${confirm.why}` : ""}?`;
    const msg = optStr(pane.program_status?.msg);
    if (msg) return msg;
    const out = previewLine(store.paneText()[pane.id]);
    if (out) return out;
  }
  return fallback;
}

function boardLine(store: Store, a: Agent, now: number): AgentLine {
  const pane = paneOf(store, a);
  const tasks = store.tasks();
  const taskId = optStr(a.task);
  const task = taskId
    ? (tasks.find((t) => t.id === taskId) ?? { id: taskId, title: "" })
    : tasks.find((t) => t.assignee === a.name && t.status !== "done" && t.status !== "cancelled");
  const status = v3Status(agentStatusOf(a.status, pane));
  return {
    name: a.name,
    harness: optStr(a.harness) ?? optStr(a.kind) ?? "",
    task: task ? task.title || task.id : "",
    activity: activityOf(store, pane, status === "idle" ? "Idle" : ""),
    status,
    age: ago(epochMs(a.last_seen), now),
    pane,
  };
}

function paneLine(store: Store, p: Pane): AgentLine {
  const status = v3Status(resolveAgentStatus(p, p.agent?.status));
  return {
    name: p.agent?.name ?? p.title ?? p.id,
    harness: optStr(p.process?.name) ?? "",
    task: "",
    activity: activityOf(store, p, status === "idle" ? "Idle" : ""),
    status,
    age: "",
    pane: p,
  };
}

/** The agent rows of `project` on the connected machine (board for the current project, else its agent panes). */
export function agentLines(store: Store, project: string, now = Date.now()): AgentLine[] {
  if (boardProject(store) === project && store.board()) return store.agents().map((a) => boardLine(store, a, now));
  return store
    .panes()
    .filter((p) => p.kind === "agent" && (p.project ?? p.agent?.project) === project)
    .map((p) => paneLine(store, p));
}

/** The project section's meta: `main · 6 agents` (branch only for the current project, when git status is loaded). */
export function projectMeta(store: Store, project: Project, agents: number): string {
  const branch = boardProject(store) === project.name ? optStr(store.gitStatus()?.branch) : null;
  const count = project.running ? `${agents} agent${agents === 1 ? "" : "s"}` : "stopped";
  return [branch, count].filter(Boolean).join(" · ");
}

/** The second line of an agent row: `Editing src/x.tsx · 4m`. */
export function activityLine(a: AgentLine): string {
  return [a.activity, a.age].filter(Boolean).join(" · ");
}

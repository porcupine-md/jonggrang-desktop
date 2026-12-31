// Board data → what the board screen shows: normalized task statuses, the
// status groups (README §5.3 / §6.3 order), counts, progress, filtering and
// an app-side log of changes seen since the screen opened (screens.md §3:
// there is no "last N ledger events" call, so the log is only what we saw).
import type { Agent, Board, LaneStatus, Lease, Pane, ReviewQueue, TaskSummary } from "../../store";
import { resolveAgentStatus, type AgentStatus, type TaskStatus } from "../../ui";

const KNOWN: TaskStatus[] = ["done", "running", "claimed", "waiting", "approval", "review", "blocked", "ready", "queued", "cancelled"];

/** A host status string → the UI table's task status. Queued with every dep done is `ready`. */
export function taskStatus(t: TaskSummary, all: readonly TaskSummary[]): TaskStatus {
  const s = String(t.status ?? "queued").toLowerCase() as TaskStatus;
  const known: TaskStatus = KNOWN.includes(s) ? s : "queued";
  if (known !== "queued") return known;
  const deps = t.deps ?? [];
  const done = (id: string) => all.find((x) => x.id === id)?.status === "done";
  return deps.every(done) ? "ready" : "queued";
}

export type GroupId = "approval" | "failed" | "running" | "ready" | "queued" | "done" | "cancelled";

export interface GroupSpec {
  id: GroupId;
  label: string;
  statuses: TaskStatus[];
  /** Collapsed until the user opens it. */
  collapsed: boolean;
}

export const GROUPS: GroupSpec[] = [
  { id: "approval", label: "AWAITING APPROVAL", statuses: ["approval"], collapsed: false },
  { id: "failed", label: "FAILED / BLOCKED", statuses: ["review", "blocked"], collapsed: false },
  { id: "running", label: "RUNNING", statuses: ["running", "claimed", "waiting"], collapsed: false },
  { id: "ready", label: "READY", statuses: ["ready"], collapsed: false },
  { id: "queued", label: "QUEUED", statuses: ["queued"], collapsed: false },
  { id: "done", label: "DONE", statuses: ["done"], collapsed: true },
  { id: "cancelled", label: "CANCELLED", statuses: ["cancelled"], collapsed: true },
];

/** A task row with its normalized status. */
export interface TaskItem {
  task: TaskSummary;
  status: TaskStatus;
}

export interface TaskGroup {
  spec: GroupSpec;
  items: TaskItem[];
}

/** Does `t` match the filter text (id, title, assignee, leased path)? */
export function matches(t: TaskSummary, leases: readonly Lease[], query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [t.id, t.title, t.assignee ?? "", ...leases.filter((l) => l.task === t.id).map((l) => l.glob)];
  return hay.some((s) => s.toLowerCase().includes(q));
}

/** Non-empty groups in display order. */
export function groupTasks(board: Board | null, query = ""): TaskGroup[] {
  const tasks = board?.tasks ?? [];
  const leases = board?.leases ?? [];
  const items = tasks.filter((t) => matches(t, leases, query)).map((t) => ({ task: t, status: taskStatus(t, tasks) }));
  return GROUPS.map((spec) => ({ spec, items: items.filter((i) => spec.statuses.includes(i.status)) })).filter(
    (g) => g.items.length > 0,
  );
}

/** Done / total (cancelled tasks do not count). */
export function progress(tasks: readonly TaskSummary[]): { done: number; total: number } {
  const live = tasks.filter((t) => t.status !== "cancelled");
  return { done: live.filter((t) => t.status === "done").length, total: live.length };
}

/** Header counts: ✔ done, ◐ running, ● claimed, ◇ approval, ✖ failed, ○ queued/ready. */
export function counts(tasks: readonly TaskSummary[]): { status: TaskStatus; n: number }[] {
  const by = (pred: (s: TaskStatus) => boolean) => tasks.filter((t) => pred(taskStatus(t, tasks))).length;
  return [
    { status: "done", n: by((s) => s === "done") },
    { status: "running", n: by((s) => s === "running" || s === "waiting") },
    { status: "claimed", n: by((s) => s === "claimed") },
    { status: "approval", n: by((s) => s === "approval") },
    { status: "review", n: by((s) => s === "review" || s === "blocked") },
    { status: "queued", n: by((s) => s === "queued" || s === "ready") },
  ];
}

/** One line of the app-side log. */
export interface LogEntry {
  seq: number;
  text: string;
  /** Task status the line is about (glyph colour), if any. */
  status?: TaskStatus;
}

/** What changed between two boards, as log lines (tasks, agents, leases). */
export function diffBoards(prev: Board | null, next: Board | null): Omit<LogEntry, "seq">[] {
  if (!prev || !next) return [];
  const out: Omit<LogEntry, "seq">[] = [];
  const old = new Map(prev.tasks.map((t) => [t.id, t]));
  for (const t of next.tasks) {
    const o = old.get(t.id);
    const s = taskStatus(t, next.tasks);
    if (!o) out.push({ text: `task ${t.id} added (${s})`, status: s });
    else if (o.status !== t.status) out.push({ text: `task ${t.id} ${o.status ?? "?"} → ${t.status ?? "?"}`, status: s });
    else if ((o.assignee ?? null) !== (t.assignee ?? null) && t.assignee) out.push({ text: `task ${t.id} claimed by ${t.assignee}`, status: s });
  }
  const oldAgents = new Map(prev.agents.map((a: Agent) => [a.name, a]));
  for (const a of next.agents) {
    const o = oldAgents.get(a.name);
    if (!o) out.push({ text: `agent ${a.name} joined (${a.kind ?? a.role ?? "agent"})` });
    else if (o.status !== a.status) out.push({ text: `agent ${a.name} ${o.status ?? "?"} → ${a.status ?? "?"}` });
  }
  const key = (l: Lease) => `${l.glob}|${l.task ?? ""}`;
  const oldLeases = new Set(prev.leases.map(key));
  const newLeases = new Set(next.leases.map(key));
  for (const l of next.leases) if (!oldLeases.has(key(l))) out.push({ text: `lease ${l.glob} → ${l.task ?? l.holder ?? "?"}` });
  for (const l of prev.leases) if (!newLeases.has(key(l))) out.push({ text: `lease ${l.glob} released` });
  return out;
}

/** The log keeps this many lines (newest first). */
export const LOG_MAX = 200;

/** One row of the Reviews section. `lanes` is empty on a host without review_list. */
export interface ReviewRow {
  id: string;
  title: string;
  assignee: string | null;
  lanes: LaneStatus[];
}

/**
 * The review queue: review_list's approvals when the host has it (0.48), else
 * the approval tasks of the older `reviews` call.
 */
export function reviewRows(queue: ReviewQueue | null, fallback: readonly TaskSummary[]): ReviewRow[] {
  if (queue) return queue.approvals.map((a) => ({ id: a.task, title: a.title, assignee: a.assignee ?? null, lanes: a.lanes }));
  return fallback.map((t) => ({ id: t.id, title: t.title, assignee: t.assignee ?? null, lanes: [] }));
}

/** A lane as pill text (v3: no glyphs; approved lanes are a blue pill): `code approved · rev`, `security · unclaimed`. */
export function laneLine(l: LaneStatus): string {
  if (l.approved) return `${l.lane} approved${l.reviewer ? ` · ${l.reviewer}` : ""}`;
  return `${l.lane} · ${l.reviewer ?? "unclaimed"}`;
}

/** One status per agent strip row (tokens.md §6): the agent's pane (host
 * program_status + unseen) merged with team_status, as every surface does. */
export function boardAgentStatus(panes: readonly Pane[], a: Agent): AgentStatus {
  return resolveAgentStatus(panes.find((p) => p.agent?.name === a.name), a.status);
}

/** When a board row last moved: the task's own timestamp when the host sends one
 * (`updated`, `updated_at`, `claimed_at`, `created`), else its assignee's
 * team_status `last_seen`; in ms (seconds are converted); null when unknown. */
export function taskSince(task: { [k: string]: unknown }, assignee?: { [k: string]: unknown } | null): number | null {
  for (const v of [task.updated, task.updated_at, task.claimed_at, task.created, assignee?.last_seen]) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  }
  return null;
}

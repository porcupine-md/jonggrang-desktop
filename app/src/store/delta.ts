// Ledger deltas (0.48 `data.delta`): patch the board in place of a
// team_status re-fetch. Mirrors the bridge's `apply_delta`
// (bridge/src/events.rs):
//
// - `task`: the event's task after the write; `null` (with the event naming a
//   task) means it was deleted, which also drops its leases.
// - `leases`: that task's leases now; they replace the task's old ones.
// - `agent`: the event's agent after the write. `name` and `status` are
//   always taken; other fields only when present, so fields the delta does
//   not carry (harness, model, usage) keep their team_status values.
//
// On top of the bridge, an agent's `task` (its claimed/running/waiting task,
// see `AgentSummary`) follows task deltas.

import type { Agent, Board, JgEvent, Lease, LedgerDelta, TaskSummary } from "./types";

type LedgerEvent = Extract<JgEvent, { type: "ledger" }>;

/** Task statuses that make the task its assignee's current one. */
export const ACTIVE_TASK_STATUSES = ["claimed", "running", "waiting"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The event's delta: the decoded `delta`, else `data.delta` as the host sent it. */
export function deltaOf(e: LedgerEvent): LedgerDelta | null {
  if (isObj(e.delta)) return e.delta;
  const d = isObj(e.data) ? e.data.delta : undefined;
  return isObj(d) ? (d as LedgerDelta) : null;
}

/** `board` patched with the event's delta, or null when the event has none
 * (a host before 0.48, or an `operator.*` event): re-fetch team_status then. */
export function applyDelta(board: Board, e: LedgerEvent): Board | null {
  if (e.family === "operator") return null;
  const d = deltaOf(e);
  if (!d) return null;
  let tasks = board.tasks;
  let leases = board.leases;
  let agents = board.agents;
  const taskId = isObj(d.task) ? d.task.id : (e.task ?? null);

  if (isObj(d.task)) {
    const t = d.task;
    const patch: Partial<TaskSummary> = {
      title: t.title,
      status: t.status ?? null,
      assignee: t.assignee ?? null,
      deps: t.deps && t.deps.length > 0 ? t.deps : null,
    };
    tasks = tasks.some((x) => x.id === t.id)
      ? tasks.map((x) => (x.id === t.id ? { ...x, ...patch } : x))
      : [...tasks, { id: t.id, title: t.title, ...patch }];
  } else if (d.task === null && taskId) {
    tasks = tasks.filter((x) => x.id !== taskId);
    leases = leases.filter((l) => l.task !== taskId);
  }

  if (Array.isArray(d.leases) && taskId) {
    const now: Lease[] = d.leases.map((l) => ({ glob: l.glob, holder: l.holder ?? null, task: taskId }));
    leases = [...leases.filter((l) => l.task !== taskId), ...now];
  }

  if (isObj(d.agent)) {
    const { pane_id, ...a } = d.agent as NonNullable<LedgerDelta["agent"]> & Record<string, unknown>;
    const patch: Record<string, unknown> = { name: a.name, status: a.status ?? null };
    for (const [k, v] of Object.entries(a)) if (k !== "name" && k !== "status" && v !== null && v !== undefined) patch[k] = v;
    if (pane_id !== null && pane_id !== undefined) patch.pane = pane_id;
    agents = agents.some((x) => x.id === a.id)
      ? agents.map((x) => (x.id === a.id ? ({ ...x, ...patch } as Agent) : x))
      : [...agents, { ...patch, id: a.id } as Agent];
  }

  if (taskId && d.task !== undefined) agents = followTask(agents, taskId, isObj(d.task) ? d.task : null);

  return { ...board, tasks, leases, agents };
}

/** The status a delta-less `task.*` event leaves its task in (jg-core's tx_set before each
 * tx_emit), and whether the event's `agent` is the assignee. Kinds not listed (note, split,
 * handed, reverted, commit_*, …) change no status or leave it unclear: team_status only. */
const TASK_EVENT_STATUS: Record<string, { status: string; assignee: "agent" | "keep" | "clear" }> = {
  "task.added": { status: "queued", assignee: "clear" },
  "task.claimed": { status: "claimed", assignee: "agent" },
  "task.running": { status: "running", assignee: "agent" },
  "task.resumed": { status: "running", assignee: "agent" },
  "task.waiting": { status: "waiting", assignee: "agent" },
  "task.approval": { status: "approval", assignee: "keep" },
  "task.done": { status: "done", assignee: "keep" },
  "task.review": { status: "review", assignee: "keep" },
  "task.blocked": { status: "blocked", assignee: "keep" }, // its agent is who blocked it
  "task.rejected": { status: "queued", assignee: "keep" }, // the assignee stays reserved
  "task.queued": { status: "queued", assignee: "clear" },
  "task.cancelled": { status: "cancelled", assignee: "clear" }, // its agent is who cancelled it
};

/** `board` patched from a delta-less `task.*` event's own fields (its kind gives the status,
 * its agent the assignee where the kind says so, `task.added`'s data.title a new card), or
 * null when the event says too little: re-fetch team_status then. The caller still re-fetches
 * in the background, which fills in what the event does not carry (deps, leases, agent rows). */
export function applyTaskEvent(board: Board, e: LedgerEvent): Board | null {
  if (e.family !== "task" || !e.task || deltaOf(e)) return null;
  const rule = TASK_EVENT_STATUS[e.kind];
  if (!rule) return null;
  const id = e.task;
  const cur = board.tasks.find((x) => x.id === id);
  let tasks: TaskSummary[];
  if (cur) {
    // team_status names the assignee; the event carries the agent's id.
    const who = e.agent ? (board.agents.find((a) => a.id === e.agent || a.name === e.agent)?.name ?? e.agent) : null;
    const assignee = rule.assignee === "agent" ? (who ?? cur.assignee ?? null) : rule.assignee === "clear" ? null : (cur.assignee ?? null);
    if (cur.status === rule.status && (cur.assignee ?? null) === assignee) return board;
    tasks = board.tasks.map((x) => (x.id === id ? { ...x, status: rule.status, assignee } : x));
  } else {
    const title = isObj(e.data) && typeof e.data.title === "string" ? e.data.title : null;
    if (e.kind !== "task.added" || title === null) return null;
    tasks = [...board.tasks, { id, title, status: rule.status, assignee: null }];
  }
  const t = tasks.find((x) => x.id === id)!;
  return { ...board, tasks, agents: followTask(board.agents, id, t) };
}

/** Sets or clears agents' current `task` after task `id` changed (`t` null: deleted). */
function followTask(agents: Agent[], id: string, t: { assignee?: string | null; status?: string | null } | null): Agent[] {
  const owner = t && t.assignee && ACTIVE_TASK_STATUSES.includes(t.status ?? "") ? t.assignee : null;
  let changed = false;
  const next = agents.map((a) => {
    const mine = owner !== null && (a.name === owner || a.id === owner);
    if (mine && a.task !== id) {
      changed = true;
      return { ...a, task: id };
    }
    if (!mine && a.task === id) {
      changed = true;
      return { ...a, task: null };
    }
    return a;
  });
  return changed ? next : agents;
}

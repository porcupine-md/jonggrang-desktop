// v4 kanban (design/v4-SPEC.md §3.3, §3.6): board data → columns and cards.
// State comes from jonggrang, never from a drag: a task's column follows its
// host status. Pure functions, tested in board.test.tsx.
import type { AgentState, AgentView, Lease, ReviewQueue, TaskSummary } from "../../store";
import { userLanesPending } from "../../store";
import type { BoardStatus } from "../../settings";
import { matches, taskSince, taskStatus } from "./model";

export type ColumnId = "queued" | "doing" | "review" | "blocked" | "done";

export interface ColumnSpec {
  id: ColumnId;
  title: string;
  /** The one line an empty column shows (08-empty-board.png). */
  empty: string;
  /** The dot colour class (v4 §2 status colours). */
  dot: string;
}

export const COLUMNS: ColumnSpec[] = [
  { id: "queued", title: "Queued", empty: "Tasks the lead planned, waiting for a free agent.", dot: "bg-faint" },
  { id: "doing", title: "Doing", empty: "An agent holds the task's leases and is working.", dot: "bg-tone-blue" },
  { id: "review", title: "Review", empty: "Gate passed and committed; waiting for a reviewer.", dot: "bg-tone-teal" },
  { id: "blocked", title: "Blocked", empty: "Waiting on another task, or stuck and asking for help.", dot: "bg-tone-violet" },
  { id: "done", title: "Done", empty: "Approved and committed.", dot: "bg-tone-green" },
];

/** The Review column's note while it has cards. */
export const REVIEW_NOTE = "Gate passed and committed; waiting for a reviewer lane";

/** Done shows this many cards, then "Show N older". */
export const DONE_VISIBLE = 4;

/** Kanban columns and the List render this many cards/rows, then "Show N more" (v6-PERF C7:
 * 90 cards per toggle took 430–540 ms). */
export const PAGE = 30;

/** The first `PAGE` of `items` unless `all`, and how many more wait behind "Show N more" (pure). */
export function pageOf<T>(items: readonly T[], all: boolean, page = PAGE): { shown: readonly T[]; more: number } {
  if (all || items.length <= page) return { shown: items, more: 0 };
  return { shown: items.slice(0, page), more: items.length - page };
}

/** The column a task sits in. A failed gate (`review`) stays in Doing with a red border;
 * cancelled tasks are not on the board (null). */
export function columnOf(t: TaskSummary, all: readonly TaskSummary[]): ColumnId | null {
  switch (taskStatus(t, all)) {
    case "queued":
    case "ready":
      return "queued";
    case "claimed":
    case "running":
    case "review":
      return "doing";
    case "approval":
      return "review";
    case "blocked":
    case "waiting":
      return "blocked";
    case "done":
      return "done";
    default:
      return null;
  }
}

export type Gate = "pass" | "fail" | "running";

/** The gate result on a card head: the host's `gate` field when it sends one, else the
 * status (approval/done passed, review failed, a claimed/running task runs it). */
export function gateOf(t: TaskSummary): Gate | null {
  const g = typeof t.gate === "string" ? t.gate.toLowerCase() : typeof t.gate === "object" && t.gate ? String((t.gate as { result?: unknown }).result ?? "").toLowerCase() : "";
  if (g === "pass" || g === "passed" || g === "ok") return "pass";
  if (g === "fail" || g === "failed") return "fail";
  if (g === "running") return "running";
  switch (t.status) {
    case "done":
    case "approval":
      return "pass";
    case "review":
      return "fail";
    case "running":
    case "claimed":
      return "running";
    default:
      return null;
  }
}

/** The card's state (v4 §2 priority): needs-you > failed > blocked > working > idle > done. */
export function cardState(t: TaskSummary, assignee: AgentView | null): AgentState {
  const mine = assignee && (!assignee.task || assignee.task.id === t.id);
  // A Done card never shows its assignee's needs-you (the agent is asked about later work). A card in
  // approval still does: its review can be waiting on the user's lane.
  if (t.status === "done") return "done";
  if (mine && assignee!.state === "needs-you") return "needs-you";
  if (t.status === "review") return "failed";
  if (t.status === "blocked" || t.status === "waiting") return "blocked";
  if (t.status === "approval") return "done";
  if (mine && assignee!.state === "failed") return "failed";
  if (t.status === "running" || t.status === "claimed") return "working";
  return "idle";
}

/** What the store knows of a task beyond team_status (`store.taskMeta`): the ledger's commit
 * and the changed-file count. */
export interface FootExtra {
  commit?: string | null;
  files?: number | null;
}

/** The card foot's right side: a short commit hash (done / review) from the task or the ledger,
 * else the changed-file count (doing) from the task or `diff {task}`. */
export function footMeta(t: TaskSummary, extra: FootExtra = {}): string | null {
  for (const raw of [t.commit, extra.commit]) {
    const c = typeof raw === "string" ? raw.trim() : "";
    if (/^[0-9a-f]{7,40}$/i.test(c)) return c.slice(0, 7);
  }
  const own = Array.isArray(t.files) ? t.files.length : typeof t.files === "number" ? t.files : typeof t.changed_files === "number" ? t.changed_files : null;
  const f = own ?? extra.files ?? null;
  if (f != null && f > 0) return `${f} ${f === 1 ? "file" : "files"}`;
  return null;
}

/** A column's order from its ⋯ menu: the board's own (default), last updated first, or by id. */
export type SortBy = "board" | "updated" | "id";

export function sortCards(cards: readonly Card[], by: SortBy): Card[] {
  if (by === "board") return [...cards];
  if (by === "id") return [...cards].sort((a, b) => a.task.id.localeCompare(b.task.id));
  return cards
    .map((c, n) => ({ c, n, at: taskSince(c.task) ?? 0 }))
    .sort((a, b) => b.at - a.at || a.n - b.n)
    .map((x) => x.c);
}

/** Deps still open ("↳ after <dep>"), one line each. */
export function openDeps(t: TaskSummary, all: readonly TaskSummary[]): string[] {
  return (t.deps ?? []).filter((id) => all.find((x) => x.id === id)?.status !== "done");
}

export interface BoardFilter {
  query: string;
  /** Only this assignee's tasks (null: all; "" : unassigned). */
  assignee: string | null;
  needsYou: boolean;
  /** Tasks a review lane of the user's waits on. */
  mine: boolean;
}

export const NO_FILTER: BoardFilter = { query: "", assignee: null, needsYou: false, mine: false };

export interface Card {
  task: TaskSummary;
  column: ColumnId;
  state: AgentState;
  assignee: AgentView | null;
}

export interface Column {
  spec: ColumnSpec;
  cards: Card[];
  /** Done only: cards hidden behind "Show N older". */
  older: number;
}

export interface KanbanInput {
  tasks: readonly TaskSummary[];
  leases: readonly Lease[];
  views: readonly AgentView[];
  reviewQueue: ReviewQueue | null;
  userLanes?: string[];
  filter: BoardFilter;
  showOlder: boolean;
}

/** Tasks a lane of the user's waits on (the Mine chip). */
export function mineIds(q: ReviewQueue | null, userLanes: string[] = []): Set<string> {
  return new Set((q?.approvals ?? []).filter((a) => userLanesPending(a, q, userLanes).length > 0).map((a) => a.task));
}

/** Every card, filtered, in its column. */
export function cardsOf(i: KanbanInput): Card[] {
  const mine = mineIds(i.reviewQueue, i.userLanes);
  const out: Card[] = [];
  for (const t of i.tasks) {
    const column = columnOf(t, i.tasks);
    if (!column) continue;
    const assignee = t.assignee ? (i.views.find((v) => v.name === t.assignee) ?? null) : null;
    const state = cardState(t, assignee);
    const f = i.filter;
    if (!matches(t, i.leases, f.query)) continue;
    if (f.assignee !== null && (t.assignee ?? "") !== f.assignee) continue;
    if (f.needsYou && state !== "needs-you" && !mine.has(t.id)) continue;
    if (f.mine && !mine.has(t.id)) continue;
    out.push({ task: t, column, state, assignee });
  }
  return out;
}

/** The five columns. Done: newest first, the last DONE_VISIBLE unless `showOlder`. */
export function columnsOf(i: KanbanInput): Column[] {
  const cards = cardsOf(i);
  return COLUMNS.map((spec) => {
    let list = cards.filter((c) => c.column === spec.id);
    let older = 0;
    if (spec.id === "done") {
      const order = list.map((c, n) => ({ c, n, at: taskSince(c.task) ?? 0 }));
      order.sort((a, b) => b.at - a.at || b.n - a.n);
      list = order.map((x) => x.c);
      if (!i.showOlder && list.length > DONE_VISIBLE) {
        older = list.length - DONE_VISIBLE;
        list = list.slice(0, DONE_VISIBLE);
      }
    }
    return { spec, cards: list, older };
  });
}

/** Header line: `project · N tasks · M in flight`, or the empty board's `no tasks yet · K agents idle`. */
export function headerLine(project: string, tasks: readonly TaskSummary[], views: readonly AgentView[]): string {
  const live = tasks.filter((t) => t.status !== "cancelled");
  if (live.length === 0) {
    const idle = views.filter((v) => v.state === "idle").length;
    return [project, "no tasks yet", idle ? `${idle} ${idle === 1 ? "agent" : "agents"} idle` : ""].filter(Boolean).join(" · ");
  }
  const flight = live.filter((t) => t.status === "claimed" || t.status === "running").length;
  return `${project} · ${live.length} ${live.length === 1 ? "task" : "tasks"} · ${flight} in flight`;
}

/** The assignees the Assignee chip offers, in board order. */
export function assigneesOf(tasks: readonly TaskSummary[]): string[] {
  return [...new Set(tasks.map((t) => t.assignee).filter((a): a is string => !!a))];
}

/** The empty board's suggested starts: a title, a line, and the prompt it puts in the goal field. */
export const SUGGESTIONS = [
  {
    id: "review",
    icon: "search",
    title: "Review the codebase and list what to fix first",
    sub: "The lead reads the repo and proposes a task list for you to approve",
    prompt: "Review the codebase and list what to fix first. Propose a task list for me to approve before anyone starts.",
  },
  {
    id: "tests",
    icon: "flask",
    title: "Get the test suite green",
    sub: "Runs the tests, then one task per failing area",
    prompt: "Run the test suite, then plan one task per failing area until it is green.",
  },
  {
    id: "roadmap",
    icon: "file-text",
    title: "Turn docs/ROADMAP.md into tasks",
    sub: "Picks up the next milestone from a file you choose",
    prompt: "Turn the next milestone in @docs/ROADMAP.md into tasks.",
  },
];

// ---------------------------------------------------------------- list view (desktop)

/** The list view's sort (header menu): ongoing rows first by state priority, then done
 * newest first (default); or last updated first, by id, or by assignee (unassigned last),
 * still with the ongoing rows above the done ones. */
export type ListSort = "state" | "updated" | "id" | "assignee";

export const LIST_SORTS: { id: ListSort; label: string }[] = [
  { id: "state", label: "State" },
  { id: "updated", label: "Updated" },
  { id: "id", label: "Id" },
  { id: "assignee", label: "Assignee" },
];

export function sortRows(cards: readonly Card[], by: ListSort): Card[] {
  if (by === "state") return [...cards];
  if (by === "assignee") {
    return cards
      .map((c, n) => ({ c, n, a: c.task.assignee ?? "" }))
      .sort((x, y) => (x.a === "" ? 1 : 0) - (y.a === "" ? 1 : 0) || x.a.localeCompare(y.a) || x.n - y.n)
      .map((x) => x.c);
  }
  return sortCards(cards, by);
}

// ---------------------------------------------------------------- status filter (list and kanban)

export const STATUS_FILTERS: { id: BoardStatus; label: string }[] = [
  { id: "ongoing", label: "Ongoing" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];

/** In flight: queued, claimed, running, review, waiting, blocked or failed (everything not done). */
export function isOngoing(c: Card): boolean {
  return c.column !== "done";
}

/** The filter's counts over the (otherwise filtered) cards. */
export function statusCounts(cards: readonly Card[]): Record<BoardStatus, number> {
  const ongoing = cards.filter(isOngoing).length;
  return { ongoing, done: cards.length - ongoing, all: cards.length };
}

/** The picked filter, else Ongoing while anything is in flight, else All. */
export function effectiveStatus(picked: BoardStatus | null, tasks: readonly TaskSummary[]): BoardStatus {
  if (picked) return picked;
  return tasks.some((t) => {
    const col = columnOf(t, tasks);
    return col !== null && col !== "done";
  })
    ? "ongoing"
    : "all";
}

/** The kanban columns the filter keeps: Ongoing hides Done, Done keeps only Done. */
export function columnsFor<T extends { spec: ColumnSpec }>(cols: readonly T[], status: BoardStatus): T[] {
  if (status === "all") return [...cols];
  return cols.filter((c) => (status === "done") === (c.spec.id === "done"));
}

/** Ongoing order: needs-you > failed > running > review > waiting/blocked > queued. */
export function ongoingRank(c: Card): number {
  if (c.state === "needs-you") return 0;
  if (c.state === "failed" || c.task.status === "review") return 1;
  if (c.column === "doing") return 2;
  if (c.column === "review") return 3;
  if (c.column === "blocked") return 4;
  return 5;
}

export interface ListRows {
  /** The rows shown, top to bottom. */
  rows: Card[];
  /** Done rows hidden behind "Show N older" (All only; the Done filter shows every one). */
  older: number;
}

/** The flat list: the filter's rows, ongoing first, then done (newest first under the State sort). */
export function listRowsOf(cards: readonly Card[], status: BoardStatus, by: ListSort = "state", showOlder = false): ListRows {
  const ongoing = status === "done" ? [] : cards.filter(isOngoing);
  let done = status === "ongoing" ? [] : cards.filter((c) => !isOngoing(c));
  const head =
    by === "state"
      ? ongoing
          .map((c, n) => ({ c, n, r: ongoingRank(c) }))
          .sort((a, b) => a.r - b.r || a.n - b.n)
          .map((x) => x.c)
      : sortRows(ongoing, by);
  done =
    by === "state"
      ? done
          .map((c, n) => ({ c, n, at: taskSince(c.task) ?? 0 }))
          .sort((a, b) => b.at - a.at || b.n - a.n)
          .map((x) => x.c)
      : sortRows(done, by);
  let older = 0;
  if (status === "all" && !showOlder && done.length > DONE_VISIBLE) {
    older = done.length - DONE_VISIBLE;
    done = done.slice(0, DONE_VISIBLE);
  }
  return { rows: [...head, ...done], older };
}

/** J/K: the next (+1) or previous (-1) row id from `cur`; the first/last row when `cur` is not shown. */
export function stepRow(ids: readonly string[], cur: string | null, dir: 1 | -1): string | null {
  if (ids.length === 0) return null;
  const at = cur ? ids.indexOf(cur) : -1;
  if (at < 0) return dir === 1 ? ids[0] : ids[ids.length - 1];
  return ids[Math.min(ids.length - 1, Math.max(0, at + dir))];
}

// ---------------------------------------------------------------- the lead planning (v6 F12, BB-06)

/** The planning line goes once the lead has made tasks and stayed idle this long (ms). */
export const PLANNING_DONE_MS = 20_000;
/** …or once it made tasks and added no new one for this long, busy or not (ms). */
export const PLANNING_QUIET_MS = 120_000;
/** It never outlives this (ms). */
export const PLANNING_MAX_MS = 30 * 60_000;

export interface PlanningClock {
  now: number;
  /** When the goal was sent. */
  goalAt: number;
  /** Tasks added since the goal. */
  tasksSoFar: number;
  /** The goal is still held in the app (not sent yet). */
  held: boolean;
  /** Since when the lead is idle (no tool, not working, not on a prompt); null: not idle or unknown. */
  idleSince: number | null;
  /** When the newest task since the goal came in; null: none yet. */
  lastTaskAt: number | null;
}

/**
 * Milliseconds until the "lead is planning" line goes (0: now). Once the lead has added a task it
 * goes after PLANNING_DONE_MS idle, or PLANNING_QUIET_MS without a new task; always by PLANNING_MAX_MS.
 * The times are absolute, so re-reading the lead (every poll) never pushes the end back.
 */
export function planningLeft(c: PlanningClock): number {
  let end = c.goalAt + PLANNING_MAX_MS;
  if (!c.held && c.tasksSoFar > 0) {
    if (c.idleSince != null) end = Math.min(end, c.idleSince + PLANNING_DONE_MS);
    if (c.lastTaskAt != null) end = Math.min(end, c.lastTaskAt + PLANNING_QUIET_MS);
  }
  return Math.max(0, end - c.now);
}

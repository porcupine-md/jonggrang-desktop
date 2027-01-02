// The ONE task-step model (BB-12, BB-13): claimed → working → gate → review → done, from the
// task's status. The inspector's CHECKS, the drawer's strip and the agent header's chip all read
// it, so they never disagree. Leases are not a step: they are released when the gate passes, so a
// "Leases" mark flipped back to empty on a task that moved forward (BB-12). The commit is made by
// the passed gate (before the review), so it belongs to the Gate step, not after Review.

import type { TaskStatus } from "./types";

/** ok: passed; running: in progress (the spinner); failed: stopped there; pending: not yet. */
export type TaskStepState = "ok" | "running" | "failed" | "pending";

export interface TaskStep {
  /** work (claimed / working), gate, review, done. */
  id: "work" | "gate" | "review" | "done";
  label: string;
  state: TaskStepState;
}

/** The steps of a task in `status` (four marks: the first reads Claimed, Working, Waiting or
 * Blocked). A task straight to done (no reviewer lane) shows Review ✓ as well. */
export function taskStepsOf(status: TaskStatus | string | null | undefined): TaskStep[] {
  const s = status ?? "queued";
  const work = (label: string, state: TaskStepState): TaskStep => ({ id: "work", label, state });
  const rest = (gate: TaskStepState, review: TaskStepState, done: TaskStepState): TaskStep[] => [
    { id: "gate", label: "Gate", state: gate },
    { id: "review", label: "Review", state: review },
    { id: "done", label: "Done", state: done },
  ];
  switch (s) {
    case "claimed":
      return [work("Claimed", "running"), ...rest("pending", "pending", "pending")];
    case "running":
      return [work("Working", "running"), ...rest("pending", "pending", "pending")];
    case "waiting":
      return [work("Waiting", "running"), ...rest("pending", "pending", "pending")];
    case "blocked":
      return [work("Blocked", "failed"), ...rest("pending", "pending", "pending")];
    case "review":
      // The gate failed: the task waits for a fix (retry).
      return [work("Working", "ok"), ...rest("failed", "pending", "pending")];
    case "approval":
      // The gate passed and committed; reviewer lanes are still open.
      return [work("Working", "ok"), ...rest("ok", "running", "pending")];
    case "done":
      return [work("Working", "ok"), ...rest("ok", "ok", "ok")];
    default:
      return [work("Working", "pending"), ...rest("pending", "pending", "pending")];
  }
}

/** The task's step as one short chip label (the agent header, BB-13): never "Done" for a task
 * that still waits in approval. */
export function taskStepLabel(status: TaskStatus | string | null | undefined): string {
  switch (status) {
    case "claimed":
      return "Claimed";
    case "running":
      return "Working";
    case "waiting":
      return "Waiting";
    case "blocked":
      return "Blocked";
    case "review":
      return "Gate failed";
    case "approval":
      return "In review";
    case "done":
      return "Done";
    case "cancelled":
      return "Cancelled";
    default:
      return "Queued";
  }
}

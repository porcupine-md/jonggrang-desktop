// Board actions as dialog specs (README §5.8): every action goes through a
// confirm or form dialog; the store rejects refused actions with a readable
// error, which the dialog shows.
import type { Store } from "../../store";
import type { ConfirmSpec } from "../../ui";

const list = (s: string | undefined) =>
  (s ?? "")
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export function addTask(store: Store): ConfirmSpec {
  return {
    title: "New Task",
    message: "Adds a task to the board. Workers claim it when its deps are done.",
    confirmLabel: "Add Task",
    fields: [
      { id: "title", label: "Title", required: true },
      { id: "id", label: "Id", placeholder: "kebab-case, optional" },
      { id: "goal", label: "Goal", multiline: true },
      { id: "paths", label: "Paths", placeholder: "src/login/**, ..." },
      { id: "deps", label: "Deps", placeholder: "task ids" },
      { id: "accept", label: "Gate command", placeholder: "npm test" },
    ],
    run: (v) =>
      store.taskAdd({
        title: v.title.trim(),
        id: v.id?.trim() || undefined,
        goal: v.goal?.trim() || undefined,
        paths: list(v.paths).length ? list(v.paths) : undefined,
        deps: list(v.deps).length ? list(v.deps) : undefined,
        accept: v.accept?.trim() || undefined,
      }),
  };
}

export function cancelTask(store: Store, id: string): ConfirmSpec {
  return {
    title: `Cancel ${id}?`,
    message: "Its leases are released and tasks that depend on it become blocked.",
    confirmLabel: "Cancel Task",
    destructive: true,
    fields: [
      { id: "reason", label: "Reason", required: true },
      { id: "replaced", label: "Replaced by", placeholder: "task id, optional" },
    ],
    run: (v) => store.taskCancel(id, v.reason.trim(), v.replaced?.trim() || undefined),
  };
}

export function retryTask(store: Store, id: string): ConfirmSpec {
  return {
    title: `Retry ${id}?`,
    message: "Puts the task back in the queue for the next worker.",
    confirmLabel: "Retry",
    run: () => store.taskRetry(id),
  };
}

export function approveTask(store: Store, id: string): ConfirmSpec {
  return {
    title: `Approve ${id}?`,
    message: "Marks the review lane approved; the task is done once every lane is.",
    confirmLabel: "Approve",
    fields: [{ id: "note", label: "Note", placeholder: "optional" }],
    run: (v) => store.reviewApprove(id, v.note?.trim() || undefined),
  };
}

export function rejectTask(store: Store, id: string): ConfirmSpec {
  return {
    title: `Reject ${id}?`,
    message: "Sends the task back to its assignee with your reason.",
    confirmLabel: "Reject",
    destructive: true,
    fields: [{ id: "reason", label: "Reason", required: true, multiline: true }],
    run: (v) => store.reviewReject(id, v.reason.trim()),
  };
}

export function addAgent(store: Store): ConfirmSpec {
  return {
    title: "New Agent",
    message: "Starts an agent in the project's team.",
    confirmLabel: "Add Agent",
    fields: [
      { id: "harness", label: "Harness", value: "claude", placeholder: "claude, pi, codex" },
      { id: "role", label: "Role", value: "worker", placeholder: "worker or reviewer" },
      { id: "name", label: "Name", placeholder: "optional" },
    ],
    run: (v) =>
      store.agentAdd({
        harness: v.harness?.trim() || undefined,
        role: v.role?.trim() || undefined,
        name: v.name?.trim() || undefined,
      }),
  };
}

export function stopAgent(store: Store, name: string, task?: string | null): ConfirmSpec {
  return {
    title: `Stop ${name}?`,
    message: task ? `It is working on ${task} and loses its context.` : "It loses its context.",
    confirmLabel: "Stop",
    destructive: true,
    run: () => store.agentStop(name),
  };
}

export function restartAgent(store: Store, name: string): ConfirmSpec {
  return {
    title: `Restart ${name}?`,
    message: "Starts it again in a new session; a task it holds stays its own.",
    confirmLabel: "Restart",
    run: () => store.agentRestart(name),
  };
}

export function promptAgent(store: Store, name: string): ConfirmSpec {
  return {
    title: `Prompt ${name}`,
    confirmLabel: "Send",
    fields: [{ id: "text", label: "Message", required: true, multiline: true }],
    run: (v) => store.agentPrompt(name, v.text),
  };
}

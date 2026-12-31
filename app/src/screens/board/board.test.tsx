// The board screen over the mock store: grouping, progress, detail (desktop
// pane / mobile sheet), confirmed actions updating live, agents, reviews,
// leases, the log, filtering and read-only mode. Plus the pure model.
import { expect, open, test } from "nsh/test";
import type { Board } from "../../store";
import { counts, diffBoards, groupTasks, laneLine, progress, reviewRows, taskSince, taskStatus } from "./model";

const ENTRY = "./board.entry.tsx";
const DESKTOP = { width: 1400, height: 900, platform: "linux" as const };

const board = (): Board => ({
  project: "app",
  tasks: [
    { id: "a", title: "A", status: "done" },
    { id: "b", title: "B", status: "queued", deps: ["a"] },
    { id: "c", title: "C", status: "queued", deps: ["b"] },
    { id: "d", title: "D", status: "approval", assignee: "w1" },
    { id: "e", title: "E", status: "review" },
    { id: "f", title: "F", status: "cancelled" },
  ],
  agents: [{ id: "a1", name: "w1", status: "idle" }],
  leases: [{ glob: "src/d/**", task: "d", holder: "w1" }],
  approvals: [],
});

test("model: statuses, groups in spec order, progress, counts, filter", () => {
  const b = board();
  expect(taskStatus(b.tasks[1], b.tasks)).toBe("ready");
  expect(taskStatus(b.tasks[2], b.tasks)).toBe("queued");
  expect(taskStatus({ id: "x", title: "x", status: "weird" }, b.tasks)).toBe("ready");
  const g = groupTasks(b);
  expect(g.map((x) => x.spec.id)).toEqual(["approval", "failed", "ready", "queued", "done", "cancelled"]);
  expect(g.find((x) => x.spec.id === "done")!.spec.collapsed).toBe(true);
  expect(progress(b.tasks)).toEqual({ done: 1, total: 5 });
  expect(counts(b.tasks).find((c) => c.status === "approval")!.n).toBe(1);
  expect(groupTasks(b, "src/d").flatMap((x) => x.items.map((i) => i.task.id))).toEqual(["d"]);
  expect(groupTasks(b, "w1").flatMap((x) => x.items.map((i) => i.task.id))).toEqual(["d"]);
});

test("model: review rows from review_list, else the approval tasks; lane lines", () => {
  const queue = {
    approvals: [{ task: "a", title: "A", assignee: "w1", lanes: [{ lane: "code", approved: true, reviewer: "rev" }, { lane: "security", approved: false }] }],
    reviewers: [],
  };
  const rows = reviewRows(queue, [{ id: "x", title: "X", status: "approval" }]);
  expect(rows.map((r) => r.id)).toEqual(["a"]);
  expect(rows[0].lanes.map(laneLine)).toEqual(["code approved · rev", "security · unclaimed"]);
  expect(reviewRows(null, [{ id: "x", title: "X", status: "approval" }])).toEqual([{ id: "x", title: "X", assignee: null, lanes: [] }]);
});

test("model: board diffs become log lines", () => {
  const a = board();
  const b = board();
  b.tasks[3] = { ...b.tasks[3], status: "done" };
  b.tasks.push({ id: "g", title: "G", status: "queued" });
  b.agents.push({ id: "a2", name: "w2", kind: "pi" });
  b.leases = [];
  const lines = diffBoards(a, b).map((l) => l.text);
  expect(lines).toContain("task d approval → done");
  expect(lines).toContain("task g added (ready)");
  expect(lines).toContain("agent w2 joined (pi)");
  expect(lines).toContain("lease src/d/** released");
  expect(diffBoards(null, b)).toEqual([]);
});

test("desktop: groups, progress, counts, agents strip", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-task-login-form");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.texts("id:board-title").join(" ")).toContain("Board · app");
  expect(app.texts("id:board-progress-text").join("")).toBe("0/3");
  expect(app.shows("id:board-group-approval")).toBe(true);
  expect(app.shows("id:board-group-running")).toBe(true);
  expect(app.shows("id:board-group-queued")).toBe(true);
  // Lease prefix on the leased task, deps on the queued one.
  expect(app.texts("id:board-task-login-form").join(" ")).toContain("src/login/**");
  expect(app.texts("id:board-task-docs").join(" ")).toContain("api-auth");
  // Rich rows: the assignee's avatar, the title, then the mono id; "queued" is a pill.
  expect(app.shows("id:board-task-login-form-avatar")).toBe(true);
  expect(app.texts("id:board-task-login-form-avatar").join("")).toBe("C");
  expect(app.texts("id:board-task-login-form-title").join("")).toBe("Login form");
  expect(app.texts("id:board-task-login-form-meta").join(" ")).toContain("worker-1 · src/login/**");
  expect(app.texts("id:board-task-docs-meta").join(" ")).toBe("after api-auth");
  expect(app.texts("id:board-task-docs-mark").join("")).toBe("Queued");
  // New task is the 28pt v3 primary button (the mockup's "Approve" fill), not a tall bright one.
  expect(app.layout("id:board-add-task")!.height).toBe(28);
  expect(app.shows("id:board-agent-strip")).toBe(true);
  expect(app.texts("id:board-agent-strip").join(" ")).toContain("worker-1");
  await app.press("id:board-chip-worker-1");
  expect(app.texts("id:opened").join("")).toContain("agent:devbox:app:worker-1");
});

test("desktop: detail pane, approve through the confirm, live update", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-task-api-auth");
  await app.press("id:board-task-api-auth");
  await app.waitFor("id:board-detail-pane");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("Token endpoint."));
  expect(app.shows("id:detail-approve")).toBe(true);
  expect(app.shows("id:detail-reject")).toBe(true);
  await app.press("id:detail-approve");
  expect(app.shows("id:board-dialog")).toBe(true);
  expect(app.texts("id:board-dialog-title").join("")).toBe("Approve api-auth?");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => !app.shows("id:board-dialog"));
  await app.waitUntil(() => app.texts("id:board-progress-text").join("") === "1/3");
  // The done group is collapsed: the task row is hidden until it is opened.
  expect(app.shows("id:board-group-done")).toBe(true);
  expect(app.shows("id:board-task-api-auth")).toBe(false);
  await app.press("id:board-group-done-toggle");
  expect(app.shows("id:board-task-api-auth")).toBe(true);
  // docs is ready now (its dep is done); the log saw the change.
  expect(app.shows("id:board-group-ready")).toBe(true);
  await app.press("id:board-section-log");
  expect(app.texts("id:board-log").join(" ")).toContain("task api-auth approval → done");
});

test("desktop: reject needs a reason; cancel with reason", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-task-api-auth");
  await app.press("id:board-task-api-auth");
  await app.waitFor("id:detail-reject");
  await app.press("id:detail-reject");
  await app.press("id:board-dialog-confirm");
  expect(app.texts("id:board-dialog-error").join("")).toContain("required");
  await app.type("id:board-dialog-field-reason", "needs tests");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => !app.shows("id:board-dialog"));
  await app.waitUntil(() => !app.shows("id:board-group-approval"));
  // Cancel the running task.
  await app.press("id:board-task-login-form");
  await app.waitFor("id:detail-cancel");
  await app.press("id:detail-cancel");
  await app.type("id:board-dialog-field-reason", "not needed");
  await app.press("id:board-dialog-confirm");
  await app.waitFor("id:board-group-cancelled");
  // Esc-free cancel button closes without acting.
  await app.press("id:board-add-task");
  await app.press("id:board-dialog-cancel");
  expect(app.shows("id:board-dialog")).toBe(false);
});

test("desktop: add task, filter, agents and reviews sections", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-task-docs");
  await app.press("id:board-add-task");
  await app.type("id:board-dialog-field-title", "Release notes");
  await app.type("id:board-dialog-field-id", "release-notes");
  await app.type("id:board-dialog-field-deps", "docs");
  await app.press("id:board-dialog-confirm");
  await app.waitFor("id:board-task-release-notes");
  await app.type("id:board-filter", "release");
  await app.waitUntil(() => !app.shows("id:board-task-docs"));
  expect(app.shows("id:board-task-release-notes")).toBe(true);
  await app.clear("id:board-filter");
  await app.type("id:board-filter", "zzz");
  await app.waitFor("id:board-empty");

  await app.press("id:board-section-agents");
  expect(app.shows("id:board-agent-worker-1")).toBe(true);
  expect(app.texts("id:board-agent-worker-1").join(" ")).toContain("login-form");
  await app.press("id:board-agent-worker-1-stop");
  expect(app.texts("id:board-dialog-message").join("")).toContain("login-form");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => app.texts("id:board-agent-worker-1").join(" ").includes("stopped"));
  await app.press("id:board-add-agent");
  await app.type("id:board-dialog-field-name", "worker-9");
  await app.press("id:board-dialog-confirm");
  await app.waitFor("id:board-agent-worker-9");

  await app.press("id:board-section-reviews");
  expect(app.shows("id:board-review-api-auth")).toBe(true);
  // The queue comes from review_list: each approval shows its lanes (no reviewer on this team).
  await app.waitFor("id:board-review-api-auth-lane-code");
  expect(app.texts("id:board-review-api-auth-lane-code").join(" ")).toContain("code · unclaimed");
  expect(app.shows("id:board-reviewers")).toBe(false);
  await app.press("id:board-section-leases");
  expect(app.texts("id:board-leases").join(" ")).toContain("src/login/**");
});

test("phone: list with chevrons, detail sheet with touch actions", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:board-task-api-auth");
  expect(app.shows("id:board-agent-strip")).toBe(false);
  expect(app.shows("id:board-counts")).toBe(false);
  await app.press("id:board-task-api-auth");
  await app.waitFor("id:detail-approve");
  expect(app.shows("id:board-detail-pane")).toBe(false);
  await app.press("id:detail-open-agent");
  expect(app.texts("id:opened").join("")).toContain("worker-2");
});

test("read-only: every action is hidden", async () => {
  const app = await open("./board.readonly.entry.tsx", DESKTOP);
  await app.waitFor("id:board-readonly");
  expect(app.shows("id:board-add-task")).toBe(false);
  expect(app.shows("id:board-strip-add-agent")).toBe(false);
  await app.press("id:board-task-api-auth");
  await app.waitFor("id:task-detail");
  expect(app.shows("id:detail-approve")).toBe(false);
  expect(app.shows("id:detail-cancel")).toBe(false);
});

test("reviews: an older host without review_list falls back to the approval tasks", async () => {
  const app = await open("./board.oldhost.entry.tsx", DESKTOP);
  await app.waitFor("id:board-task-api-auth");
  await app.press("id:board-section-reviews");
  await app.waitFor("id:board-review-api-auth");
  expect(app.shows("id:board-review-api-auth-lane-code")).toBe(false);
  expect(app.shows("id:board-reviewers")).toBe(false);
});

test("task row age: the task's timestamp, else the assignee's last_seen (seconds or ms)", () => {
  const now = 1_798_747_516_000;
  expect(taskSince({ updated: now / 1000 - 240 })).toBe(now - 240_000);
  expect(taskSince({}, { last_seen: now / 1000 - 60 })).toBe(now - 60_000);
  expect(taskSince({ claimed_at: now - 5000 }, { last_seen: 1 })).toBe(now - 5000);
  expect(taskSince({}, null)).toBe(null);
  expect(taskSince({ updated: "x" }, { last_seen: 0 })).toBe(null);
});

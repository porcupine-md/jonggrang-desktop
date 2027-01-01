// The board: the v4 kanban (desktop: columns, cards, New task box to the lead,
// card menu, filter chips, empty board) and the grouped list (phone, and the
// list entry at desktop width: grouping, detail, confirmed actions, agents,
// reviews, leases, log). Plus the pure models.
import { expect, open, test } from "nsh/test";
import type { AgentView, Board, TaskSummary } from "../../store";
import { type Card, cardState, columnOf, columnsOf, footMeta, gateOf, headerLine, listGroupsOf, NO_FILTER, openDeps, sortCards, sortRows, stepRow, visibleRowIds } from "./kanbanModel";
import { parseBoardViews } from "../../settings";
import { contextMeter } from "../agent";
import { counts, diffBoards, groupTasks, laneLine, progress, reviewRows, taskSince, taskStatus } from "./model";

const ENTRY = "./board.entry.tsx";
const LIST = "./board.list.entry.tsx";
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

test("list desktop: groups, progress, counts, agents strip", async () => {
  const app = await open(LIST, DESKTOP);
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

test("list desktop: detail pane, approve through the confirm, live update", async () => {
  const app = await open(LIST, DESKTOP);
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

test("list desktop: reject needs a reason; cancel with reason", async () => {
  const app = await open(LIST, DESKTOP);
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

test("list desktop: add task, filter, agents and reviews sections", async () => {
  const app = await open(LIST, DESKTOP);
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
  expect(app.shows("id:board-newtask")).toBe(false);
  expect(app.shows("id:board-card-api-auth-menu-button")).toBe(false);
  await app.press("id:board-card-api-auth");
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

// ------------------------------------------------------------ kanban (v4 §3.3, §3.6)


const view = (name: string, state: AgentView["state"], task: TaskSummary | null = null): AgentView => ({
  id: name, name, role: "worker", harness: "claude", pane: null, task, state, states: [state], needsInput: null, confirm: null, unseen: false, lastOutputAt: null, activity: null,
});

test("kanban model: columns, gate, card state, foot, deps, header", () => {
  const all: TaskSummary[] = [
    { id: "q", title: "Q", status: "queued", deps: ["d"] },
    { id: "r", title: "R", status: "running", assignee: "w1" },
    { id: "f", title: "F", status: "review", assignee: "w2", files: ["a", "b"] },
    { id: "a", title: "A", status: "approval", commit: "a41c9e2ffeed" },
    { id: "b", title: "B", status: "waiting" },
    { id: "x", title: "X", status: "cancelled" },
    ...Array.from({ length: 6 }, (_, n) => ({ id: `d${n}`, title: `D${n}`, status: "done" as const, updated: 100 + n })),
    { id: "d", title: "D", status: "done", updated: 1 },
  ];
  expect(all.map((t) => columnOf(t, all))).toEqual(["queued", "doing", "doing", "review", "blocked", null, "done", "done", "done", "done", "done", "done", "done"]);
  expect([gateOf(all[0]), gateOf(all[1]), gateOf(all[2]), gateOf(all[3])]).toEqual([null, "running", "fail", "pass"]);
  expect(gateOf({ id: "g", title: "g", status: "running", gate: "failed" })).toBe("fail");
  expect(footMeta(all[2])).toBe("2 files");
  expect(footMeta(all[3])).toBe("a41c9e2");
  expect(footMeta({ id: "m", title: "m", commit: "api-auth: Auth API" })).toBe(null);
  expect(openDeps(all[0], all)).toEqual([]);
  expect(openDeps({ id: "z", title: "z", deps: ["r", "d"] }, all)).toEqual(["r"]);
  // Card state priority: needs-you over failed; failed gate; blocked; working.
  expect(cardState(all[2], view("w2", "needs-you", all[2]))).toBe("needs-you");
  expect(cardState(all[2], view("w2", "idle", all[2]))).toBe("failed");
  expect(cardState(all[4], null)).toBe("blocked");
  expect(cardState(all[1], view("w1", "idle", all[1]))).toBe("working");
  // The assignee's needs-you on another task does not mark this card.
  expect(cardState(all[1], view("w1", "needs-you", all[2]))).toBe("working");
  const cols = columnsOf({ tasks: all, leases: [], views: [], reviewQueue: null, filter: NO_FILTER, showOlder: false });
  const done = cols.find((c) => c.spec.id === "done")!;
  expect(done.cards.map((c) => c.task.id)).toEqual(["d5", "d4", "d3", "d2"]);
  expect(done.older).toBe(3);
  const more = columnsOf({ tasks: all, leases: [], views: [], reviewQueue: null, filter: NO_FILTER, showOlder: true });
  expect(more.find((c) => c.spec.id === "done")!.cards.length).toBe(7);
  const w1 = columnsOf({ tasks: all, leases: [], views: [], reviewQueue: null, filter: { ...NO_FILTER, assignee: "w1" }, showOlder: false });
  expect(w1.flatMap((c) => c.cards.map((x) => x.task.id))).toEqual(["r"]);
  expect(headerLine("app", all, [])).toBe("app · 12 tasks · 1 in flight");
  expect(headerLine("app", [], [view("lead", "idle"), view("w1", "idle")])).toBe("app · no tasks yet · 2 agents idle");
});

test("kanban: columns and cards on desktop", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.texts("id:board-summary").join("")).toBe("app · 3 tasks · 1 in flight");
  for (const c of ["queued", "doing", "review", "blocked", "done"]) expect(app.shows(`id:board-col-${c}`)).toBe(true);
  expect(app.texts("id:board-col-doing").join(" ")).toContain("Login form");
  expect(app.texts("id:board-col-review").join(" ")).toContain("Auth API");
  expect(app.texts("id:board-col-review").join(" ")).toContain("waiting for a reviewer lane");
  expect(app.texts("id:board-col-queued").join(" ")).toContain("Write docs");
  expect(app.texts("id:board-card-docs").join(" ")).toContain("↳ after api-auth");
  expect(app.texts("id:board-card-docs").join(" ")).toContain("unassigned");
  // Gate marks are icons (v5 §4): circle-check for a pass, the blue spinner while it runs.
  expect(app.accessibility("id:board-card-api-auth-gate")!.label).toBe("gate pass");
  expect(app.shows("id:board-card-api-auth-gate-icon")).toBe(true);
  expect(app.texts("id:board-card-api-auth-gate").join("")).toBe("gate");
  expect(app.shows("id:board-card-login-form-gate-spinner")).toBe(true);
  expect(app.texts("id:board-card-login-form-foot").join(" ")).toContain("worker-1");
  // No drag: the list screen's sections are gone; the phone list is not drawn.
  expect(app.shows("id:board-section")).toBe(false);
  // Click opens the task (TaskDetail until the drawer is wired); a second click closes it.
  await app.press("id:board-card-api-auth");
  await app.waitFor("id:board-detail-pane");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("Token endpoint."));
  await app.press("id:detail-approve");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => app.texts("id:board-col-done").join(" ").includes("Auth API"));
  // docs' dep is done now: no "after" line.
  expect(app.texts("id:board-card-docs").join(" ")).not.toContain("after api-auth");
});

test("kanban: New task box prompts the lead; header New task is the task_add form", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-newtask");
  expect(app.texts("id:board-newtask").join(" ")).toContain("The lead plans it");
  await app.type("id:board-newtask-input", "Add 2FA to the login form");
  expect(app.value("id:board-newtask-input")).toBe("Add 2FA to the login form");
  await app.press("id:board-newtask-add");
  await app.waitUntil(() => app.value("id:board-newtask-input") === "");
  // Sent to the lead (store.newTask → agent_prompt), not task_add: no card appears.
  expect(app.shows("id:board-newtask-error")).toBe(false);
  expect(app.shows("id:board-card-add-2fa-to-the-login-form")).toBe(false);
  await app.press("id:board-add-task");
  expect(app.texts("id:board-dialog-title").join("")).toBe("New Task");
  await app.type("id:board-dialog-field-title", "Release notes");
  await app.type("id:board-dialog-field-id", "release-notes");
  await app.press("id:board-dialog-confirm");
  await app.waitFor("id:board-card-release-notes");
  expect(app.texts("id:board-col-queued").join(" ")).toContain("Release notes");
});

test("kanban: card menu retries a failed gate and cancels; filter and chips", async () => {
  const app = await open("./board.v4.entry.tsx", DESKTOP);
  await app.waitFor("id:board-card-billing");
  // billing failed its gate: it stays in Doing with a red Failed pill and ✗ gate.
  expect(app.texts("id:board-col-doing").join(" ")).toContain("Invoice totals");
  expect(app.accessibility("id:board-card-billing-gate")!.label).toBe("gate fail");
  expect(app.texts("id:board-card-billing-status").join("")).toBe("Failed");
  // docs waits on a dep: Blocked column, violet Blocked pill.
  expect(app.texts("id:board-col-blocked").join(" ")).toContain("Write docs");
  expect(app.texts("id:board-card-docs-status").join("")).toBe("Blocked");
  // worker-1's permission prompt and worker-7's product lane make their cards need you.
  await app.waitUntil(() => app.texts("id:board-card-login-form-status").join("") === "Needs you");
  expect(app.texts("id:board-card-api-auth-status").join("")).toBe("Needs you");
  await app.waitFor("id:board-needs-you");
  expect(app.texts("id:board-needs-you").join("")).toContain("Needs you · ");
  await app.press("id:board-needs-you");
  await app.waitUntil(() => !app.shows("id:board-card-theme"));
  expect(app.shows("id:board-card-login-form")).toBe(true);
  expect(app.shows("id:board-card-billing")).toBe(false);
  await app.press("id:board-needs-you");
  // Mine: the review waiting on the user's product lane.
  await app.press("id:board-mine");
  await app.waitUntil(() => !app.shows("id:board-card-login-form"));
  expect(app.shows("id:board-card-api-auth")).toBe(true);
  await app.press("id:board-mine");
  await app.type("id:board-filter", "invoice");
  await app.waitUntil(() => !app.shows("id:board-card-login-form"));
  expect(app.shows("id:board-card-billing")).toBe(true);
  await app.clear("id:board-filter");
  // Retry through the card menu and its confirm.
  // The card ⋯ shows on hover only.
  expect(app.shows("id:board-card-billing-menu-button")).toBe(false);
  await app.hover("id:board-card-billing");
  await app.press("id:board-card-billing-menu-button");
  await app.press("id:board-card-billing-menu-retry");
  expect(app.texts("id:board-dialog-title").join("")).toBe("Retry billing?");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => app.texts("id:board-col-queued").join(" ").includes("Invoice totals"));
  // Cancel needs a reason; the card leaves the board.
  await app.hover("id:board-card-search");
  await app.press("id:board-card-search-menu-button");
  await app.press("id:board-card-search-menu-cancel");
  await app.type("id:board-dialog-field-reason", "not needed");
  await app.press("id:board-dialog-confirm");
  await app.waitUntil(() => !app.shows("id:board-card-search"));
});

test("kanban: empty board shows zero columns and the goal box to the lead", async () => {
  const app = await open("./board.empty.entry.tsx", DESKTOP);
  await app.waitFor("id:board-start");
  expect(app.texts("id:board-summary").join("")).toContain("no tasks yet");
  for (const c of ["queued", "doing", "review", "blocked", "done"]) {
    expect(app.texts(`id:board-col-${c}-count`).join("")).toBe("0");
    expect(app.shows(`id:board-col-${c}-empty`)).toBe(true);
  }
  expect(app.texts("id:board-col-review-empty").join("")).toContain("waiting for a reviewer");
  expect(app.texts("id:board-start-title").join("")).toBe("What should the team build?");
  expect(app.texts("id:board-start").join(" ")).toContain("@lead");
  // A suggested start fills the goal; Send goes to the lead.
  await app.press("id:board-start-suggest-tests");
  expect(app.value("id:board-start-goal") ?? "").toContain("test suite");
  await app.press("id:board-start-send");
  await app.waitFor("id:board-start-sent");
  expect(app.value("id:board-start-goal") ?? "").toBe("");
});

test("kanban: tablet scrolls the columns sideways; phone keeps the list", async () => {
  const tablet = await open(ENTRY, { width: 800, height: 900, platform: "linux" });
  await tablet.waitFor("id:board-card-login-form");
  expect(tablet.shows("id:board-columns")).toBe(true);
  expect(tablet.layout("id:board-col-done")!.x).toBeGreaterThan(800);
  const phone = await open(ENTRY, { width: 390, height: 844 });
  await phone.waitFor("id:board-task-login-form");
  expect(phone.shows("id:board-columns")).toBe(false);
});

test("kanban: relaunch shows a loading skeleton until team_status answers; forgotten assignees keep a name", async () => {
  const app = await open("./board.loading.entry.tsx", DESKTOP);
  await app.waitFor("id:board-loading");
  // Not the empty-project onboarding, nor the "No lead" warning.
  expect(app.shows("id:board-start")).toBe(false);
  expect(app.shows("id:board-start-nolead")).toBe(false);
  expect(app.shows("id:board-loading-done")).toBe(true);
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:board-loading")).toBe(false);
  expect(app.texts("id:board-card-old-one-assignee").join("")).toBe("worker-7");
  expect(app.texts("id:board-card-older-assignee").join("")).toBe("former agent");
});

test("kanban model: foot meta falls back to the ledger commit and the diff file count; column sort", () => {
  const t: TaskSummary = { id: "t", title: "T", status: "approval" };
  expect(footMeta(t, { commit: "a41c9e2ffeed" })).toBe("a41c9e2");
  expect(footMeta(t, { files: 3 })).toBe("3 files");
  expect(footMeta({ ...t, commit: "b00b1e5" }, { commit: "a41c9e2" })).toBe("b00b1e5");
  expect(footMeta(t, { commit: "not a hash", files: 0 })).toBe(null);
  const cards = [
    { task: { id: "b", title: "B", updated: 1 } },
    { task: { id: "a", title: "A", updated: 5 } },
    { task: { id: "c", title: "C" } },
  ] as unknown as Card[];
  expect(sortCards(cards, "board").map((c) => c.task.id)).toEqual(["b", "a", "c"]);
  expect(sortCards(cards, "id").map((c) => c.task.id)).toEqual(["a", "b", "c"]);
  expect(sortCards(cards, "updated").map((c) => c.task.id)).toEqual(["a", "b", "c"]);
});

test("kanban: header icons and key hints, Needs you always shown, / and N keys, column menu", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:board-filter-icon")).toBe(true);
  expect(app.texts("id:board-filter-hint").join("")).toBe("/");
  expect(app.shows("id:board-assignee-button-chevron")).toBe(true);
  expect(app.shows("id:board-add-task-icon")).toBe(true);
  expect(app.texts("id:board-add-task-hint").join("")).toBe("N");
  expect(app.texts("id:board-needs-you").join("")).toMatch(/^Needs you · \d+$/);
  // It counts the Inbox's Needs-you section (agents waiting too), not only needs-you cards.
  // (The mock's worker-2 reads needs-you with no prompt to answer: a card pill, but no Inbox item.)
  expect(app.texts("id:board-needs-you").join("")).toBe(`Needs you · ${app.texts("id:attention-needs").join("")}`);
  await app.keyboard.press("n");
  expect(app.texts("id:board-dialog-title").join("")).toBe("New Task");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:board-dialog-title"));
  await app.keyboard.press("/");
  await app.waitUntil(() => !app.shows("id:board-filter-hint"));
  // Column ⋯: collapse hides the cards, sort by id reorders them.
  await app.press("id:board-col-doing-menu-button");
  await app.press("id:board-col-doing-menu-collapse");
  await app.waitFor("id:board-col-doing-collapsed");
  expect(app.shows("id:board-card-login-form")).toBe(false);
  await app.press("id:board-col-doing-menu-button");
  await app.press("id:board-col-doing-menu-collapse");
  await app.waitFor("id:board-card-login-form");
});

test("kanban: ⌘L docks a composer to the lead; Esc closes it", async () => {
  const app = await open("./board.dock.entry.tsx", DESKTOP);
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:board-dock")).toBe(false);
  await app.keyboard.press("mod+l");
  await app.waitFor("id:board-dock");
  expect(app.texts("id:board-dock").join(" ")).toContain("lead");
  // The input has the focus.
  await app.keyboard.press("x");
  expect(app.value("id:board-dock >> id:composer-input")).toBe("x");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:board-dock"));
});

test("kanban: empty box: recipient chip picks another agent, icons on the starts", async () => {
  const app = await open("./board.empty.entry.tsx", DESKTOP);
  await app.waitFor("id:board-start");
  expect(app.texts("id:board-start-to-name").join("")).toBe("@lead");
  for (const s of ["review", "tests", "roadmap"]) expect(app.shows(`id:board-start-suggest-${s}-icon`)).toBe(true);
  expect(app.texts("id:board-start-foot").join(" ")).toContain("New task (N)");
  await app.press("id:board-start-to");
  await app.waitFor("id:board-start-to-menu");
  const other = "worker-1";
  expect(other).toBeTruthy();
  await app.press(`id:board-start-to-menu-${other}`);
  await app.waitUntil(() => app.texts("id:board-start-to-name").join("") === `@${other}`);
  expect(app.texts("id:board-start-send").join("")).toContain(`Send to ${other}`);
});

test("context meter: clamps past 100% and keeps the host's numbers in the tooltip", () => {
  expect(contextMeter(null)).toBeNull();
  expect(contextMeter(0.5, 100000)).toEqual({ fill: 0.5, label: "100k / 200k", tip: null });
  expect(contextMeter(0.42)).toEqual({ fill: 0.42, label: "42%", tip: null });
  expect(contextMeter(1.26, 252000)).toEqual({ fill: 1, label: "100%+", tip: "host reports 252k / 200k budget" });
  expect(contextMeter(1.26)).toEqual({ fill: 1, label: "100%+", tip: "host reports 126% of its budget" });
});

// ---------------------------------------------------------------- list mode (desktop)

const VIEW_KEY = "jonggrang.boardView";

test("list mode model: groups in column order with counts, sorts, J/K steps", () => {
  const b = board();
  const groups = listGroupsOf({ tasks: b.tasks, leases: [], views: [], reviewQueue: null, filter: NO_FILTER, showOlder: false });
  expect(groups.map((g) => g.spec.id)).toEqual(["queued", "doing", "review", "blocked", "done"]);
  expect(groups.map((g) => g.count)).toEqual([2, 1, 1, 0, 1]);
  const byId = listGroupsOf({ tasks: b.tasks, leases: [], views: [], reviewQueue: null, filter: NO_FILTER, showOlder: false }, "id");
  expect(byId[0].rows.map((r) => r.task.id)).toEqual(["b", "c"]);
  const cards = [
    { task: { id: "a", title: "A" } },
    { task: { id: "b", title: "B", assignee: "zed" } },
    { task: { id: "c", title: "C", assignee: "amy" } },
  ] as unknown as Card[];
  expect(sortRows(cards, "assignee").map((c) => c.task.id)).toEqual(["c", "b", "a"]);
  const ids = visibleRowIds(groups, { queued: true });
  expect(ids).toEqual(["e", "d", "a"]);
  expect(stepRow(ids, null, 1)).toBe("e");
  expect(stepRow(ids, null, -1)).toBe("a");
  expect(stepRow(ids, "d", 1)).toBe("a");
  expect(stepRow(ids, "a", 1)).toBe("a");
  expect(stepRow([], null, 1)).toBe(null);
  expect(parseBoardViews('{"app":"list","x":"grid"}')).toEqual({ app: "list" });
  expect(parseBoardViews("not json")).toEqual({});
});

test("list mode: the switch and V / mod+shift+L toggle it, remembered per project", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:board-view-kanban")).toBe(true);
  expect(app.shows("id:board-list")).toBe(false);
  expect(app.shows("id:board-sort")).toBe(false);
  await app.press("id:board-view-list");
  await app.waitFor("id:board-row-login-form");
  expect(app.shows("id:board-columns")).toBe(false);
  expect(app.shows("id:board-sort")).toBe(true);
  await app.waitUntil(() => (app.storage()[VIEW_KEY] ?? "").includes('"list"'));
  expect(JSON.parse(app.storage()[VIEW_KEY])).toEqual({ app: "list" });
  await app.keyboard.press("v");
  await app.waitFor("id:board-card-login-form");
  expect(app.shows("id:board-list")).toBe(false);
  await app.keyboard.press("mod+shift+l");
  await app.waitFor("id:board-row-login-form");
  // A relaunch opens the project in the view it was left in; another project keeps Kanban.
  const again = await open(ENTRY, { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await again.waitFor("id:board-row-login-form");
  expect(again.shows("id:board-columns")).toBe(false);
  const other = await open(ENTRY, { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ elsewhere: "list" }) } });
  await other.waitFor("id:board-card-login-form");
  expect(other.shows("id:board-list")).toBe(false);
  // The phone keeps its own list whatever the setting says.
  const phone = await open(ENTRY, { width: 390, height: 844, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await phone.waitFor("id:board-task-login-form");
  expect(phone.shows("id:board-list")).toBe(false);
});

test("list mode: rows grouped by state with the kanban's counts; rows carry the card's facts", async () => {
  const app = await open("./board.v4.entry.tsx", { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await app.waitFor("id:board-row-billing");
  const want: Record<string, string> = { queued: "1", doing: "4", review: "1", blocked: "1", done: "1" };
  for (const [g, n] of Object.entries(want)) expect(app.texts(`id:board-list-group-${g}-count`).join("")).toBe(n);
  expect(app.layout("id:board-list-group-queued")!.y).toBeLessThan(app.layout("id:board-list-group-doing")!.y);
  expect(app.layout("id:board-list-group-blocked")!.y).toBeLessThan(app.layout("id:board-list-group-done")!.y);
  expect(app.texts("id:board-list-group-doing").join(" ")).toContain("Invoice totals");
  expect(app.layout("id:board-row-billing")!.height).toBe(36);
  expect(app.texts("id:board-row-billing-status").join("")).toBe("Failed");
  expect(app.accessibility("id:board-row-billing-gate")!.label).toBe("gate fail");
  expect(app.texts("id:board-row-search").join(" ")).toContain("↳ after api-routes");
  expect(app.texts("id:board-row-docs-status").join("")).toBe("Blocked");
  expect(app.shows("id:board-row-docs-mark")).toBe(true);
  // Collapse a group from its header.
  await app.press("id:board-list-group-doing-toggle");
  await app.waitUntil(() => !app.shows("id:board-row-billing"));
  expect(app.texts("id:board-list-group-doing-count").join("")).toBe("4");
  await app.press("id:board-list-group-doing-toggle");
  await app.waitFor("id:board-row-billing");
  // Sort menu: by id within each group.
  await app.press("id:board-sort-button");
  await app.press("id:board-sort-id");
  await app.waitUntil(() => app.texts("id:board-sort-button").join("") === "Sort: id");
  expect(app.layout("id:board-row-api-routes")!.y).toBeLessThan(app.layout("id:board-row-signup")!.y);
  // Hover ⋯ retries the failed gate through the confirm.
  expect(app.shows("id:board-row-billing-menu-button")).toBe(false);
  await app.hover("id:board-row-billing");
  await app.press("id:board-row-billing-menu-button");
  await app.press("id:board-row-billing-menu-retry");
  expect(app.texts("id:board-dialog-title").join("")).toBe("Retry billing?");
});

test("list mode: filter, chips and New task apply to both views", async () => {
  const app = await open("./board.v4.entry.tsx", DESKTOP);
  await app.waitFor("id:board-card-billing");
  await app.type("id:board-filter", "invoice");
  await app.waitUntil(() => !app.shows("id:board-card-login-form"));
  await app.press("id:board-view-list");
  await app.waitFor("id:board-row-billing");
  expect(app.shows("id:board-row-login-form")).toBe(false);
  expect(app.texts("id:board-list-group-doing-count").join("")).toBe("1");
  expect(app.texts("id:board-list-group-queued").join(" ")).toContain("No matching tasks");
  await app.clear("id:board-filter");
  await app.waitFor("id:board-row-login-form");
  await app.press("id:board-mine");
  await app.waitUntil(() => !app.shows("id:board-row-login-form"));
  expect(app.shows("id:board-row-api-auth")).toBe(true);
  await app.press("id:board-view-kanban");
  await app.waitFor("id:board-card-api-auth");
  expect(app.shows("id:board-card-login-form")).toBe(false);
  await app.press("id:board-mine");
  await app.press("id:board-view-list");
  await app.waitFor("id:board-row-login-form");
  await app.press("id:board-add-task");
  expect(app.texts("id:board-dialog-title").join("")).toBe("New Task");
  await app.type("id:board-dialog-field-title", "Release notes");
  await app.type("id:board-dialog-field-id", "release-notes");
  await app.press("id:board-dialog-confirm");
  await app.waitFor("id:board-row-release-notes");
});

test("list mode: J/K move, enter opens the task, X selects, click opens", async () => {
  const app = await open("./board.v4.entry.tsx", { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await app.waitFor("id:board-row-search");
  await app.keyboard.press("j");
  await app.keyboard.press("j");
  await app.keyboard.press("k");
  await app.keyboard.press("enter");
  await app.waitFor("id:board-detail-pane");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("search"));
  await app.keyboard.press("j");
  await app.keyboard.press("x");
  await app.waitFor("id:board-list-picked");
  expect(app.texts("id:board-list-picked-count").join("")).toBe("1 selected");
  expect(app.shows("id:board-row-login-form-picked")).toBe(true);
  await app.press("id:board-list-picked-clear");
  await app.waitUntil(() => !app.shows("id:board-list-picked"));
  await app.press("id:board-row-api-auth");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("Token endpoint."));
});

test("list mode: the empty board and the loading skeleton", async () => {
  const empty = await open("./board.empty.entry.tsx", { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await empty.waitFor("id:board-start");
  expect(empty.shows("id:board-list")).toBe(true);
  for (const g of ["queued", "doing", "review", "blocked", "done"]) {
    expect(empty.texts(`id:board-list-group-${g}-count`).join("")).toBe("0");
    expect(empty.shows(`id:board-list-group-${g}-empty`)).toBe(true);
  }
  const loading = await open("./board.loading.entry.tsx", { ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }) } });
  await loading.waitFor("id:board-loading");
  expect(loading.shows("id:board-start")).toBe(false);
  expect(loading.shows("id:board-loading-done")).toBe(true);
  await loading.waitFor("id:board-row-login-form");
  expect(loading.shows("id:board-loading")).toBe(false);
  expect(loading.texts("id:board-list-group-done-count").join("")).toBe("2");
});

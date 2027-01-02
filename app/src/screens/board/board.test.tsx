// The board: the v4 kanban (desktop: columns, cards, New task box to the lead,
// card menu, filter chips, empty board) and the grouped list (phone, and the
// list entry at desktop width: grouping, detail, confirmed actions, agents,
// reviews, leases, log). Plus the pure models.
import { expect, open, test } from "nsh/test";
import type { AgentView, Board, TaskSummary } from "../../store";
import { PLANNING_DONE_MS, PLANNING_MAX_MS, PLANNING_QUIET_MS, planningLeft } from "./kanbanModel";
import { type Card, cardsOf, cardState, columnOf, columnsFor, columnsOf, effectiveStatus, footMeta, gateOf, headerLine, listRowsOf, NO_FILTER, openDeps, PAGE, pageOf, sortCards, sortRows, statusCounts, stepRow } from "./kanbanModel";
import { parseBoardStatuses, parseBoardViews } from "../../settings";
import { contextMeter } from "../agent";
import { trustFailureText } from "./trust";
import { counts, diffBoards, groupTasks, laneLine, progress, reviewRows, taskSince, taskStatus } from "./model";

const ENTRY = "./board.entry.tsx";
const LIST = "./board.list.entry.tsx";
const DESKTOP = { width: 1400, height: 900, platform: "linux" as const };
const VIEW_KEY = "jonggrang.boardView";
const STATUS_KEY = "jonggrang.boardStatus";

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
  // A done task never takes its assignee's needs-you (asked about later work).
  expect(cardState({ ...all[2], status: "done" }, view("w2", "needs-you", { ...all[2], status: "done" }))).toBe("done");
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
  for (const c of ["queued", "doing", "review", "blocked"]) expect(app.shows(`id:board-col-${c}`)).toBe(true);
  // Ongoing (the default while work is in flight) hides the Done column.
  expect(app.shows("id:board-col-done")).toBe(false);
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
  // Ongoing (the default while work is in flight) hides Done: the approved card leaves the board.
  await app.waitUntil(() => !app.shows("id:board-card-api-auth"));
  expect(app.shows("id:board-col-done")).toBe(false);
  await app.press("id:board-status-all");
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

test("v6 F3: trust dialogs count in Needs you and the banner's Trust all answers every agent", async () => {
  const app = await open("./board.trust.entry.tsx", DESKTOP);
  await app.waitFor("id:board-trust");
  await app.waitUntil(() => app.texts("id:trust-banner-text").join("") === "2 agents wait for a trust prompt");
  // The board count is the Inbox's Needs-you section, and both trust dialogs are in it.
  const needs = () => Number(app.texts("id:attention-needs").join(""));
  await app.waitUntil(() => needs() >= 2);
  expect(app.texts("id:board-needs-you").join("")).toBe(`Needs you · ${needs()}`);
  const before = needs();
  await app.press("id:trust-all");
  await app.waitUntil(() => !app.shows("id:board-trust"));
  await app.waitUntil(() => needs() === before - 2);
  expect(app.texts("id:board-needs-you").join("")).toBe(`Needs you · ${needs()}`);
  expect(app.texts("id:last-error").join("")).toBe("");
});

test("v6 F3: trust banner on the phone list; an agent Trust all can't trust stays and is named in the toast", async () => {
  const app = await open("./board.trustfail.entry.tsx", DESKTOP);
  await app.waitFor("id:board-trust");
  await app.waitUntil(() => app.texts("id:trust-banner-text").join("") === "2 agents wait for a trust prompt");
  await app.press("id:trust-all");
  await app.waitUntil(() => app.texts("id:trust-banner-text").join("") === "lead waits for a trust prompt");
  expect(app.texts("id:trust-all").join("")).toBe("Trust");
  await app.waitUntil(() => app.texts("id:last-error").join("").startsWith("Couldn't trust lead: "));
  expect(app.texts("id:last-error").join("")).toContain("denied by policy");
  expect(app.texts("id:last-error").join("")).not.toContain("worker-1");
});

test("v6 F3: trustFailureText names each agent Trust all could not trust", () => {
  expect(trustFailureText([])).toBe(null);
  expect(trustFailureText([{ agent: "lead", error: "refused" }])).toBe("Couldn't trust lead: refused");
  expect(trustFailureText([{ agent: "lead", error: "a" }, { agent: "w1", error: "b" }])).toBe("Couldn't trust lead: a · w1: b");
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
  // v6 F12: the lead planning, not the same empty card.
  await app.waitFor("id:board-start-planning");
  expect(app.texts("id:board-start-planning-title").join("")).toBe("lead is planning · 0 tasks so far");
  expect(app.value("id:board-start-goal") ?? "").toBe("");
});

test("v6 F1 F12: a goal for a lead on its trust dialog is held, sent once trusted; the board shows it planning", async () => {
  const app = await open("./board.planning.entry.tsx", DESKTOP);
  await app.waitFor("id:board-start");
  await app.waitFor("id:trust-banner");
  await app.type("id:board-start-goal", "A wc-style CLI with tests");
  await app.press("id:board-start-send");
  await app.waitFor("id:board-start-planning");
  const title = () => app.texts("id:board-start-planning-title").join("");
  expect(title()).toBe("Queued · sends when lead is ready (trust prompt open)");
  // Nothing went to the host yet, and the box is free for more.
  expect(app.value("id:board-start-goal") ?? "").toBe("");
  await app.press("id:board-start-planning-open");
  expect(app.texts("id:opened").join("")).toContain("lead");
  // Trusted: the held goal goes out; the lead's first task lands; the line moves above the columns.
  await app.press("id:trust-all");
  await app.waitFor("id:board-card-plan-1", { timeout: 8000 });
  await app.waitFor("id:board-planning");
  expect(app.texts("id:board-planning-title").join("")).toBe("lead is planning · 1 task so far");
  // BB-18: the filter was All on the empty board; the lead's first task does not switch it to Ongoing.
  expect(app.shows("id:board-col-done")).toBe(true);
  await app.press("id:board-planning-close");
  await app.waitUntil(() => !app.shows("id:board-planning"));
});

test("v6 F1: the New task box sends to the ready lead through the same path and clears", async () => {
  const app = await open("./board.planning.entry.tsx", DESKTOP);
  await app.waitFor("id:trust-banner");
  // The empty board has no Queued box: a goal first, so the lead's task brings the columns.
  await app.type("id:board-start-goal", "plan");
  await app.press("id:board-start-send");
  await app.press("id:trust-all");
  await app.waitFor("id:board-newtask", { timeout: 8000 });
  await app.type("id:board-newtask-input", "Add --words");
  await app.press("id:board-newtask-add");
  await app.waitUntil(() => app.value("id:board-newtask-input") === "");
  expect(app.shows("id:board-newtask-error")).toBe(false);
});

test("kanban: tablet scrolls the columns sideways; phone keeps the list", async () => {
  const tablet = await open(ENTRY, { width: 800, height: 900, platform: "linux", storage: { [STATUS_KEY]: JSON.stringify({ app: "all" }) } });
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
  await app.press("id:board-status-all");
  await app.waitFor("id:board-card-old-one");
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

test("stable: the goal box sends on Enter; Shift+Enter is a newline; Cmd/Ctrl+Enter also sends", async () => {
  const app = await open("./board.empty.entry.tsx", DESKTOP);
  await app.waitFor("id:board-start");
  await app.type("id:board-start-goal", "Add a wc-style CLI");
  await app.keyboard.press("shift+enter");
  await app.keyboard.press("x");
  expect(app.value("id:board-start-goal") ?? "").toBe("Add a wc-style CLI\nx");
  expect(app.shows("id:board-start-planning")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("id:board-start-planning");
  expect(app.value("id:board-start-goal") ?? "").toBe("");
  await app.type("id:board-start-goal", "more");
  await app.keyboard.press("mod+enter");
  await app.waitUntil(() => (app.value("id:board-start-goal") ?? "") === "");
});

test("stable: the ⌘L dock to the lead sends on Enter; Shift+Enter is a newline", async () => {
  const app = await open("./board.dock.entry.tsx", DESKTOP);
  await app.waitFor("id:board-card-login-form");
  await app.keyboard.press("mod+l");
  await app.waitFor("id:board-dock");
  await app.keyboard.press("h");
  await app.keyboard.press("shift+enter");
  await app.keyboard.press("i");
  expect(app.value("id:board-dock >> id:composer-input")).toBe("h\ni");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.value("id:board-dock >> id:composer-input") === "");
  await app.keyboard.press("y");
  await app.keyboard.press("mod+enter");
  await app.waitUntil(() => app.value("id:board-dock >> id:composer-input") === "");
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

const V4 = "./board.v4.entry.tsx";
const asList = (extra: Record<string, string> = {}) => ({ ...DESKTOP, storage: { [VIEW_KEY]: JSON.stringify({ app: "list" }), ...extra } });

test("list mode model: flat rows ongoing first by priority, done newest first; status filter", () => {
  const all: TaskSummary[] = [
    { id: "q", title: "Q", status: "queued" },
    { id: "w", title: "W", status: "waiting" },
    { id: "ap", title: "AP", status: "approval" },
    { id: "r", title: "R", status: "running", assignee: "w1" },
    { id: "f", title: "F", status: "review" },
    { id: "n", title: "N", status: "running", assignee: "w2" },
    { id: "d1", title: "D1", status: "done", updated: 1 },
    { id: "d2", title: "D2", status: "done", updated: 2 },
    { id: "x", title: "X", status: "cancelled" },
    ...Array.from({ length: 4 }, (_, n) => ({ id: `o${n}`, title: `O${n}`, status: "done" as const, updated: 0 })),
  ];
  const cards = cardsOf({ tasks: all, leases: [], views: [view("w2", "needs-you", all[5])], reviewQueue: null, filter: NO_FILTER, showOlder: false });
  expect(statusCounts(cards)).toEqual({ ongoing: 6, done: 6, all: 12 });
  expect(listRowsOf(cards, "ongoing").rows.map((c) => c.task.id)).toEqual(["n", "f", "r", "ap", "w", "q"]);
  expect(listRowsOf(cards, "done").rows.map((c) => c.task.id).slice(0, 2)).toEqual(["d2", "d1"]);
  expect(listRowsOf(cards, "done").older).toBe(0);
  const every = listRowsOf(cards, "all");
  expect(every.rows.length).toBe(6 + 4);
  expect(every.older).toBe(2);
  expect(listRowsOf(cards, "all", "state", true).rows.length).toBe(12);
  // Other sorts keep ongoing above done.
  expect(listRowsOf(cards, "all", "id", true).rows.map((c) => c.task.id).slice(0, 6)).toEqual(["ap", "f", "n", "q", "r", "w"]);
  const cards2 = [
    { task: { id: "a", title: "A" }, column: "queued" },
    { task: { id: "b", title: "B", assignee: "zed" }, column: "queued" },
    { task: { id: "c", title: "C", assignee: "amy" }, column: "queued" },
  ] as unknown as Card[];
  expect(sortRows(cards2, "assignee").map((c) => c.task.id)).toEqual(["c", "b", "a"]);
  // Default: Ongoing while anything is in flight, else All; a pick wins.
  expect(effectiveStatus(null, all)).toBe("ongoing");
  expect(effectiveStatus(null, [all[6], all[8]])).toBe("all");
  expect(effectiveStatus("done", all)).toBe("done");
  const cols = columnsOf({ tasks: all, leases: [], views: [], reviewQueue: null, filter: NO_FILTER, showOlder: false });
  expect(columnsFor(cols, "ongoing").map((c) => c.spec.id)).toEqual(["queued", "doing", "review", "blocked"]);
  expect(columnsFor(cols, "done").map((c) => c.spec.id)).toEqual(["done"]);
  expect(columnsFor(cols, "all").length).toBe(5);
  expect(stepRow(["a", "b"], null, 1)).toBe("a");
  expect(stepRow(["a", "b"], null, -1)).toBe("b");
  expect(stepRow(["a", "b"], "b", 1)).toBe("b");
  expect(stepRow([], null, 1)).toBe(null);
  expect(parseBoardViews('{"app":"list","x":"grid"}')).toEqual({ app: "list" });
  expect(parseBoardViews("not json")).toEqual({});
  expect(parseBoardStatuses('{"app":"done","x":"some"}')).toEqual({ app: "done" });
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
  const again = await open(ENTRY, asList());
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

test("list mode: one flat list, candi status icons, ongoing first; rows carry the card's facts", async () => {
  const app = await open(V4, asList());
  await app.waitFor("id:board-row-billing");
  // No group sections, no explanation lines.
  for (const g of ["queued", "doing", "review", "blocked", "done"]) expect(app.shows(`id:board-list-group-${g}`)).toBe(false);
  expect(app.texts("id:board-list").join(" ")).not.toContain("waiting for a free agent");
  // Ongoing is the default while work is in flight: the done task is hidden.
  expect(app.shows("id:board-row-theme")).toBe(false);
  const icon: Record<string, [string, string]> = {
    "login-form": ["◐", "running"],
    billing: ["✖", "gate failed"],
    "api-auth": ["◇", "awaiting approval"],
    docs: ["◔", "waiting"],
    search: ["○", "queued"],
  };
  for (const [id, [glyph, label]] of Object.entries(icon)) {
    expect(app.texts(`id:board-row-${id}-mark-glyph`).join("")).toBe(glyph);
    expect(app.accessibility(`id:board-row-${id}-mark`)!.label).toBe(label);
  }
  // needs-you (three agents wait on the user here) > failed > running > review > waiting > queued.
  await app.waitUntil(() => app.texts("id:board-row-login-form-status").join("") === "Needs you");
  const order = ["login-form", "signup", "api-auth", "billing", "api-routes", "docs", "search"].map((id) => app.layout(`id:board-row-${id}`)!.y);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(app.layout("id:board-row-billing")!.height).toBe(36);
  expect(app.accessibility("id:board-row-billing-gate")!.label).toBe("gate fail");
  expect(app.texts("id:board-row-search").join(" ")).toContain("↳ after api-routes");
  expect(app.texts("id:board-row-billing-assignee").join("")).toBe("worker-4");
  expect(app.shows("id:board-row-billing-avatar")).toBe(true);
  // All adds the done row with ✔ at the bottom.
  await app.press("id:board-status-all");
  await app.waitFor("id:board-row-theme");
  expect(app.texts("id:board-row-theme-mark-glyph").join("")).toBe("✔");
  expect(app.layout("id:board-row-theme")!.y).toBeGreaterThan(app.layout("id:board-row-search")!.y);
  // Sort is an icon menu: by id (ongoing still above done).
  await app.press("id:board-sort-button");
  await app.press("id:board-sort-id");
  await app.waitUntil(() => app.accessibility("id:board-sort-button")!.label === "Sort: id");
  expect(app.layout("id:board-row-api-routes")!.y).toBeLessThan(app.layout("id:board-row-signup")!.y);
  expect(app.layout("id:board-row-theme")!.y).toBeGreaterThan(app.layout("id:board-row-signup")!.y);
  // Hover ⋯ retries the failed gate through the confirm.
  expect(app.shows("id:board-row-billing-menu-button")).toBe(false);
  await app.hover("id:board-row-billing");
  await app.press("id:board-row-billing-menu-button");
  await app.press("id:board-row-billing-menu-retry");
  expect(app.texts("id:board-dialog-title").join("")).toBe("Retry billing?");
});

test("list mode: Ongoing / Done / All with counts, remembered per project; the kanban follows it", async () => {
  const app = await open(V4, asList());
  await app.waitFor("id:board-row-billing");
  expect(app.texts("id:board-status-ongoing-count").join("")).toBe("7");
  expect(app.texts("id:board-status-done-count").join("")).toBe("1");
  expect(app.texts("id:board-status-all-count").join("")).toBe("8");
  await app.press("id:board-status-done");
  await app.waitFor("id:board-row-theme");
  expect(app.shows("id:board-row-billing")).toBe(false);
  await app.waitUntil(() => (app.storage()[STATUS_KEY] ?? "").includes('"done"'));
  expect(JSON.parse(app.storage()[STATUS_KEY])).toEqual({ app: "done" });
  // Kanban with Done shows only the Done column.
  await app.press("id:board-view-kanban");
  await app.waitFor("id:board-card-theme");
  expect(app.shows("id:board-col-done")).toBe(true);
  expect(app.shows("id:board-col-doing")).toBe(false);
  // Kanban with Ongoing hides Done.
  await app.press("id:board-status-ongoing");
  await app.waitFor("id:board-col-doing");
  expect(app.shows("id:board-col-done")).toBe(false);
  expect(app.shows("id:board-card-theme")).toBe(false);
  await app.press("id:board-status-all");
  await app.waitFor("id:board-col-done");
  // Counts follow the other filters.
  await app.type("id:board-filter", "invoice");
  await app.waitUntil(() => app.texts("id:board-status-all-count").join("") === "1");
  expect(app.texts("id:board-status-ongoing-count").join("")).toBe("1");
  // A relaunch keeps the pick.
  const again = await open(V4, asList({ [STATUS_KEY]: JSON.stringify({ app: "done" }) }));
  await again.waitFor("id:board-row-theme");
  expect(again.shows("id:board-row-billing")).toBe(false);
  expect(again.accessibility("id:board-status-done")!.selected ?? true).toBeTruthy();
});

test("list mode: nothing in flight defaults to All; Ongoing shows one quiet line with Show all", async () => {
  const app = await open("./board.done.entry.tsx", asList());
  await app.waitFor("id:board-row-login-form");
  expect(app.texts("id:board-status-ongoing-count").join("")).toBe("0");
  await app.press("id:board-status-ongoing");
  await app.waitFor("id:board-list-empty");
  expect(app.texts("id:board-list-empty").join(" ")).toContain("Nothing in flight");
  expect(app.shows("id:board-row-login-form")).toBe(false);
  await app.press("id:board-list-show-all");
  await app.waitFor("id:board-row-login-form");
  expect(app.shows("id:board-list-empty")).toBe(false);
});

test("list mode: a gone agent keeps its last known name, muted, without the avatar", async () => {
  const app = await open("./board.loading.entry.tsx", asList({ [STATUS_KEY]: JSON.stringify({ app: "all" }) }));
  await app.waitFor("id:board-row-old-one");
  expect(app.texts("id:board-row-old-one-assignee").join("")).toBe("worker-7");
  expect(app.shows("id:board-row-old-one-avatar")).toBe(false);
  expect(app.texts("id:board-row-older-assignee").join("")).toBe("a99");
  expect(app.texts("id:board-row-older").join(" ")).not.toContain("former agent");
  expect(app.shows("id:board-row-older-avatar")).toBe(false);
  expect(app.shows("id:board-row-login-form-avatar")).toBe(true);
});

test("list mode: the header fits one row at 1000pt", async () => {
  const app = await open(V4, { ...asList(), width: 1000 });
  await app.waitFor("id:board-row-billing");
  const title = app.layout("id:board-title")!;
  for (const id of ["board-view", "board-status", "board-filter-box", "board-assignee-button", "board-needs-you", "board-mine", "board-sort-button", "board-add-task"]) {
    const l = app.layout(`id:${id}`)!;
    expect(Math.abs(l.y + l.height / 2 - (title.y + title.height / 2))).toBeLessThan(4);
    expect(l.x + l.width).toBeLessThanOrEqual(1000);
  }
  expect(app.layout("id:board-header")!.height).toBeLessThan(50);
});

test("list mode: filter, chips and New task apply to both views", async () => {
  const app = await open(V4, DESKTOP);
  await app.waitFor("id:board-card-billing");
  await app.type("id:board-filter", "invoice");
  await app.waitUntil(() => !app.shows("id:board-card-login-form"));
  await app.press("id:board-view-list");
  await app.waitFor("id:board-row-billing");
  expect(app.shows("id:board-row-login-form")).toBe(false);
  await app.type("id:board-filter", "nothing-like-this");
  await app.waitFor("id:board-list-empty");
  expect(app.texts("id:board-list-empty").join(" ")).toContain("No matching tasks");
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
  const app = await open(V4, asList());
  await app.waitFor("id:board-row-search");
  await app.waitUntil(() => app.texts("id:board-row-login-form-status").join("") === "Needs you");
  await app.keyboard.press("j");
  await app.keyboard.press("j");
  await app.keyboard.press("k");
  await app.keyboard.press("enter");
  await app.waitFor("id:board-detail-pane");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("Build the login form."));
  await app.keyboard.press("j");
  await app.keyboard.press("x");
  await app.waitFor("id:board-list-picked");
  expect(app.texts("id:board-list-picked-count").join("")).toBe("1 selected");
  expect(app.shows("id:board-row-signup-picked")).toBe(true);
  await app.press("id:board-list-picked-clear");
  await app.waitUntil(() => !app.shows("id:board-list-picked"));
  await app.press("id:board-row-api-auth");
  await app.waitUntil(() => app.texts("id:task-detail").join(" ").includes("Token endpoint."));
});

test("list mode: the empty board and the loading skeleton", async () => {
  const empty = await open("./board.empty.entry.tsx", asList());
  await empty.waitFor("id:board-start");
  expect(empty.shows("id:board-list-group-queued")).toBe(false);
  expect(empty.shows("id:board-list-empty")).toBe(false);
  const loading = await open("./board.loading.entry.tsx", asList());
  await loading.waitFor("id:board-loading");
  expect(loading.shows("id:board-start")).toBe(false);
  await loading.waitFor("id:board-row-login-form");
  expect(loading.shows("id:board-loading")).toBe(false);
  expect(loading.texts("id:board-status-done-count").join("")).toBe("2");
});

// v6 F5: cards and rows don't move under the pointer.
const HOLD = "./board.hold.entry.tsx";

test("held kanban: a card that leaves while the pointer is over the board stays faded in place until it leaves", async () => {
  const app = await open(HOLD, DESKTOP);
  await app.waitFor("id:board-card-search");
  await app.hover("id:board-card-search");
  await app.waitFor("id:board-card-search-gone", { timeout: 8000 });
  expect(app.shows("id:board-card-search")).toBe(false);
  expect(app.viewStyle("id:board-card-search-gone")!.effectiveOpacity).toBeLessThan(1);
  await app.hover("id:board-filter");
  await app.waitUntil(() => !app.shows("id:board-card-search-gone"), { timeout: 5000 });
});

test("held list: a row that leaves while the pointer is over the list stays faded in place until it leaves", async () => {
  const app = await open(HOLD, asList());
  await app.waitFor("id:board-row-search");
  await app.hover("id:board-row-search");
  await app.waitFor("id:board-row-search-gone", { timeout: 8000 });
  expect(app.viewStyle("id:board-row-search-gone")!.effectiveOpacity).toBeLessThan(1);
  await app.hover("id:board-filter");
  await app.waitUntil(() => !app.shows("id:board-row-search-gone"), { timeout: 5000 });
  expect(app.shows("id:board-row-search")).toBe(false);
});

// v6-PERF C7: long columns and lists render the first PAGE cards/rows, then "Show N more".
const LONG = "./board.long.entry.tsx";

test("long board model: pageOf caps at PAGE and counts the rest", () => {
  const xs = Array.from({ length: 93 }, (_, i) => i);
  expect(pageOf(xs, false).shown.length).toBe(PAGE);
  expect(pageOf(xs, false).more).toBe(93 - PAGE);
  expect(pageOf(xs, true)).toEqual({ shown: xs, more: 0 });
  expect(pageOf(xs.slice(0, PAGE), false).more).toBe(0);
});

test("long board: Queued shows the first 30 cards and Show N more; the List caps too", async () => {
  const app = await open(LONG, DESKTOP);
  await app.waitFor("id:board-card-q01");
  // The fixture's `docs` is queued too: 91 cards, 30 shown.
  expect(app.texts("id:board-col-queued-count").join("")).toBe("91");
  expect(app.shows("id:board-card-q29")).toBe(true);
  expect(app.shows("id:board-card-q30")).toBe(false);
  expect(app.accessibility("id:board-col-queued-more")!.label).toBe("Show 61 more");
  await app.press("id:board-col-queued-more");
  await app.waitFor("id:board-card-q90");
  expect(app.accessibility("id:board-col-queued-more")!.label).toBe("Show fewer");
  await app.press("id:board-view-list");
  await app.waitFor("id:board-row-q01");
  expect(app.shows("id:board-row-q90")).toBe(false);
  const more = app.accessibility("id:board-list-more")!.label;
  expect(more).toMatch(/^Show \d+ more$/);
  await app.press("id:board-list-more");
  await app.waitFor("id:board-row-q90");
  expect(app.accessibility("id:board-list-more")!.label).toBe("Show fewer");
});

test("BB-06: the planning line ends after the lead idles, or goes quiet, once it has made tasks", () => {
  const base = { now: 1_000_000, goalAt: 900_000, tasksSoFar: 0, held: false, idleSince: null, lastTaskAt: null };
  // No task yet: only the cap.
  expect(planningLeft({ ...base, idleSince: 990_000 })).toBe(900_000 + PLANNING_MAX_MS - 1_000_000);
  // Tasks in, the lead idle since 5 s: 15 s left, however often it is re-read.
  expect(planningLeft({ ...base, tasksSoFar: 2, idleSince: 995_000 })).toBe(PLANNING_DONE_MS - 5_000);
  // Idle for longer than PLANNING_DONE_MS (the user opens the board later): over now.
  expect(planningLeft({ ...base, tasksSoFar: 2, idleSince: 1_000_000 - PLANNING_DONE_MS - 1 })).toBe(0);
  // Busy, but no new task for PLANNING_QUIET_MS: over.
  expect(planningLeft({ ...base, tasksSoFar: 2, lastTaskAt: 1_000_000 - PLANNING_QUIET_MS })).toBe(0);
  // A goal still held in the app never ends early.
  expect(planningLeft({ ...base, tasksSoFar: 2, held: true, idleSince: 0 })).toBeGreaterThan(0);
});

test("BB-20: five Kanban columns fit a 1280pt window; narrower, a cue shows more to the right", async () => {
  const app = await open(ENTRY, { width: 1280, height: 800, platform: "linux", storage: { [STATUS_KEY]: JSON.stringify({ app: "all" }) } });
  await app.waitFor("id:board-card-login-form");
  const row = app.layout("id:board-columns")!;
  const done = app.layout("id:board-col-done")!;
  expect(done.x + done.width).toBeLessThanOrEqual(row.x + row.width);
  expect(app.shows("id:board-columns-more")).toBe(false);
  const tablet = await open(ENTRY, { width: 800, height: 900, platform: "linux", storage: { [STATUS_KEY]: JSON.stringify({ app: "all" }) } });
  await tablet.waitFor("id:board-card-login-form");
  expect(tablet.shows("id:board-columns-more")).toBe(true);
});

test("BB-21: Kanban → List keeps the toolbar in place", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.waitFor("id:board-card-login-form");
  const before = app.layout("id:board-filter-box")!.x;
  const summary = app.layout("id:board-summary")!.width;
  await app.press("id:board-view-list");
  await app.waitFor("id:board-sort-button");
  expect(app.layout("id:board-filter-box")!.x).toBe(before);
  expect(app.layout("id:board-summary")!.width).toBe(summary);
});

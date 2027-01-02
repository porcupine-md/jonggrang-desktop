// v5 C3b (design/v5-GAPS.md §1.6, §2): the workspace's right rail (Since,
// done deps, CheckStrip with "last run", failed-gate summary, the task-less
// AGENT / RECENT TASKS rail, lease request avatar + age) and the Terminal
// tab's frame bar, over workspace.entry.tsx (MockBackend.v4()).
import { expect, open, test } from "nsh/test";
import { shortAge } from "../agent/ApprovalCard";
import { gateFailSummary, railClock, railSteps } from "../agent/Rail";
import { frameMeta } from "./AgentView";

const ENTRY = "./workspace.entry.tsx";
const DESK = { width: 1440, height: 900, platform: "linux" as const };
type App = Awaited<ReturnType<typeof open>>;
const opened = (app: App) => app.texts("id:opened").join(" ");
const text = (app: App, id: string) => app.texts(`id:${id}`).join(" ");

test("model: fail summary, clock, ages, frame meta, strip states", () => {
  expect(gateFailSummary("PASS a\nFAIL b\nTests: 1 failed, 41 passed\ngate failed: exit 1")).toBe("Gate failed: 1 test failed");
  expect(gateFailSummary("Tests 6 failed | 18 passed")).toBe("Gate failed: 6 tests failed");
  expect(gateFailSummary("error[E0308]: mismatched types")).toBe("error[E0308]: mismatched types");
  expect(gateFailSummary(null)).toBe("Gate failed");
  const now = new Date(2027, 0, 1, 11, 0).getTime();
  expect(railClock(new Date(2027, 0, 1, 10, 42).getTime(), now)).toBe("10:42");
  expect(railClock(new Date(2026, 11, 31, 9, 5).getTime(), now)).toBe("Dec 31 09:05");
  expect(shortAge(now - 125_000, now)).toBe("2m");
  expect(shortAge(now - 5_000, now)).toBe("5s");
  expect(shortAge(now - 3 * 3600_000, now)).toBe("3h");
  expect(shortAge(null, now)).toBe("");
  expect(frameMeta("w1:p3", { cols: 118, rows: 36 }, "/home/me/code/app")).toBe("w1:p3 · 118×36 · ~/code/app");
  expect(frameMeta("w1:p3", null, null)).toBe("w1:p3");
  expect(frameMeta("w1:p3", { cols: 0, rows: 0 }, null)).toBe("w1:p3");
  // BB-12: the rail shows the drawer's steps; Leases is no step (released when the gate passes).
  expect(railSteps("done").map((s) => `${s.label}:${s.state}`)).toEqual(["Working:ok", "Gate:ok", "Review:ok", "Done:ok"]);
  expect(railSteps("approval").find((s) => s.id === "review")!.state).toBe("running");
});

test("rail: Since from the claim, CheckStrip icons, done deps get a check", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:rail-task");
  // No ledger yet: no Since, and no Status either.
  expect(app.shows("id:rail-since")).toBe(false);
  expect(text(app, "rail-task")).not.toContain("Status");
  await app.press("id:hook-ledger");
  await app.waitFor("id:rail-since");
  expect(text(app, "rail-since")).toBe("00:42");
  // Working runs (spinner) or shows its icon, the rest pending (dashed icons), no last run before the gate ran.
  expect(app.shows("id:rail-check-work-icon") || app.shows("id:rail-check-work-spinner")).toBe(true);
  expect(app.shows("id:rail-check-gate-icon")).toBe(true);
  expect(app.shows("id:rail-check-last")).toBe(false);
  // worker-5 waits on api-routes: no check until it is done.
  await app.press("id:pick-worker-5");
  await app.waitFor("id:rail-dep-api-routes");
  expect(app.shows("id:rail-dep-api-routes-done")).toBe(false);
  await app.press("id:hook-dep-done");
  await app.waitFor("id:rail-dep-api-routes-done");
});

test("rail: a pending review is the blue spinner and the gate time is 'last run'", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:hook-ledger");
  await app.press("id:pick-worker-7");
  await app.waitFor("id:rail-check-review-spinner");
  expect(app.shows("id:rail-check-gate-icon")).toBe(true);
  await app.waitFor("id:rail-check-last");
  expect(text(app, "rail-check-last")).toBe("last run 00:58");
});

test("rail: a failed gate summarises the fail count; Send failure has the send icon", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-4");
  await app.waitFor("id:rail-gate-failed");
  await app.waitUntil(() => text(app, "rail-gate-summary") === "Gate failed: 1 test failed");
  expect(app.shows("id:rail-send-failure")).toBe(true);
  await app.press("id:rail-gate-log");
  expect(opened(app)).toContain("task:billing:gate:");
});

test("rail: a task-less agent shows AGENT and RECENT TASKS", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:hook-cwd");
  await app.press("id:hook-ledger");
  await app.press("id:pick-lead");
  await app.waitFor("id:rail-agent");
  expect(text(app, "rail-no-task")).toBe("lead has no task.");
  expect(text(app, "rail-agent-role")).toContain("lead");
  expect(text(app, "rail-agent-harness")).toContain("claude");
  expect(text(app, "rail-agent-model")).toContain("Sonnet"); // BB-26: the composer chip's friendly name, not the raw id
  expect(text(app, "rail-agent-pane")).toContain("w1:p1");
  await app.waitUntil(() => text(app, "rail-agent-cwd").includes("~/code/app"));
  // It finished nothing yet: no RECENT TASKS section.
  expect(app.shows("id:rail-recent")).toBe(false);
  await app.press("id:hook-lead-done");
  await app.waitFor("id:rail-recent");
  // The mock's done event has no time: seed the ledger again, as task_ledger would.
  await app.press("id:hook-ledger");
  await app.waitUntil(() => text(app, "rail-recent-task").includes("00:30"));
  expect(text(app, "rail-recent-task")).toContain("Dark theme");
  expect(text(app, "rail-recent-task")).toContain("a41c9e2");
  await app.press("id:rail-recent-task");
  expect(opened(app)).toContain("task:theme::");
});

test("rail: a lease request shows the asker's harness and its age", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:agent-rail");
  await app.press("id:hook-lease-request");
  await app.waitFor("id:lease-request");
  expect(app.shows("id:lease-request-harness")).toBe(true);
  expect(text(app, "lease-request-age")).toMatch(/^\d+s$/);
});

test("terminal: the frame bar shows the program, pane and cwd, with copy / search / pop out", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:hook-cwd");
  await app.waitFor("id:tab-terminal");
  await app.press("id:tab-terminal");
  await app.waitFor("id:frame-bar");
  expect(app.shows("id:agent-header")).toBe(false);
  expect(text(app, "frame-program")).toBe("claude");
  await app.waitUntil(() => text(app, "frame-meta").startsWith("w1:p2") && text(app, "frame-meta").includes("~/code/app"));
  await app.press("id:frame-copy");
  await app.waitFor("id:frame-copied");
  await app.press("id:frame-search");
  await app.waitFor("id:frame-find");
  await app.type("id:frame-find", "rm -rf");
  await app.waitUntil(() => /^[1-9]\d* lines?$/.test(text(app, "frame-find-count")));
  await app.press("id:frame-search");
  expect(app.shows("id:frame-find")).toBe(false);
  await app.press("id:frame-popout");
  expect(opened(app)).toContain("@tab");
});

test("split: the terminal panel is unframed, with no frame bar", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:workspace-split");
  await app.press("id:workspace-split");
  await app.press("label:worker-3");
  await app.waitFor("id:split-status");
  await app.press("id:tab-terminal >> nth=1");
  await app.waitFor("id:workspace-terminal");
  await app.waitFor("id:pane");
  expect(app.shows("id:frame-bar")).toBe(false);
  expect(app.shows("id:agent-header")).toBe(false);
});

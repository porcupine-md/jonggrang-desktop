// Activity over the mock store: live feed from the event loop, report history, filters, open.
import { expect, open, test } from "nsh/test";

const ENTRY = "./activity.entry.tsx";
const list = (app: Awaited<ReturnType<typeof open>>) => app.texts("id:activity-list").join("|");

test("desktop: history, live events grouped by day, filters, open", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  expect(app.shows("id:screen-activity")).toBe(true);
  // History from report on first open (an older day).
  await app.waitFor("id:activity-row-report-docs");
  expect(list(app)).toContain("worker-1 finished docs Write docs · commit 2f8b6d4");
  expect(app.texts("id:activity-footer").join(" ")).toContain("task history from report");

  // Live events from the store's loop: agent status, task, review, lease.
  await app.press("id:hook-block-w1");
  await app.waitUntil(() => list(app).includes("worker-1 needs you"));
  await app.press("id:hook-task-done");
  await app.waitUntil(() => list(app).includes("worker-1 finished login-form Login form"));
  await app.press("id:hook-approve");
  await app.waitUntil(() => list(app).includes("api-auth Auth API approved"));
  await app.press("id:hook-lease");
  await app.waitUntil(() => list(app).includes("worker-1 released for login-form"));
  expect(app.shows("id:activity-day-today")).toBe(true);
  // Newest first; today above the report's day.
  const all = list(app);
  expect(all.indexOf("released")).toBeLessThan(all.indexOf("needs you"));
  expect(all.indexOf("TODAY")).toBeLessThan(all.indexOf("Write docs"));

  // Kind filter: hide agents.
  await app.press("id:activity-kind-agent");
  expect(list(app)).not.toContain("needs you");
  expect(list(app)).toContain("approved");
  await app.press("id:activity-kind-agent");
  expect(list(app)).toContain("needs you");

  // Agent filter.
  await app.press("id:activity-agent-button");
  await app.press("label:worker-2");
  await app.waitUntil(() => !list(app).includes("needs you"));
  expect(list(app)).toContain("approved");
  await app.press("id:activity-agent-button");
  await app.press("label:All agents");
  await app.waitUntil(() => list(app).includes("needs you"));

  // Everything filtered out: the filtered empty state, Show all resets.
  for (const k of ["agent", "task", "review", "lease"]) await app.press(`id:activity-kind-${k}`);
  await app.waitFor("id:activity-empty-filtered");
  await app.press("id:activity-empty-filtered-action");
  await app.waitFor("id:activity-list");

  // Click an agent row opens its pane; a task row opens the Board and the task.
  await app.press("label:worker-1 needs you");
  await app.waitUntil(() => app.texts("id:opened").join(" ").includes("agent:devbox:"));
  expect(app.texts("id:opened").join(" ")).toContain("worker-1");
  await app.press("id:activity-row-report-docs");
  await app.waitUntil(() => app.texts("id:opened").join(" ").includes("view:board"));
  await app.waitUntil(() => app.texts("id:detail").join("") === "docs");
});

test("phone: rows, and the nothing-needs-you empty state", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  expect(app.shows("id:screen-activity")).toBe(true);
  await app.waitFor("id:activity-row-report-docs");
  await app.press("id:hook-clear");
  await app.waitFor("id:activity-empty");
  expect(app.texts("id:activity-empty").join(" ")).toContain("Nothing needs you.");
  // A live event fills it again.
  await app.press("id:hook-block-w1");
  await app.waitUntil(() => list(app).includes("worker-1 needs you"));
});

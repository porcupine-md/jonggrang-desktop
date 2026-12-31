// Inbox over the mock store: buckets, unread, desktop hover actions, mobile swipes, toasts.
import { expect, open, test } from "nsh/test";

const ENTRY = "./inbox.entry.tsx";

test("desktop: grouped rows, hover actions, open, approve, toasts", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:inbox-row-worker-1");
  expect(app.shows("id:screen-inbox")).toBe(true);
  expect(app.shows("id:inbox-section-working")).toBe(true);
  expect(app.shows("id:inbox-section-idle")).toBe(true);
  expect(app.shows("id:inbox-section-approval")).toBe(true);
  expect(app.shows("id:inbox-calm")).toBe(false); // api-auth awaits approval
  // Section order: approval before working before idle.
  const all = app.texts("id:inbox-list").join("|");
  expect(all.indexOf("AWAITING APPROVAL")).toBeLessThan(all.indexOf("WORKING"));
  expect(all.indexOf("WORKING")).toBeLessThan(all.indexOf("IDLE"));

  // worker-1 starts needing you: NEEDS YOU section on top, count badge, unread dot, toast.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-section-needs");
  expect(app.texts("id:inbox-count-needs").join("")).toContain("1");
  expect(app.shows("id:inbox-row-worker-1-unread")).toBe(true);
  await app.waitFor("id:inbox-toast-worker-1");
  expect(app.texts("id:inbox-toast-worker-1").join(" ")).toContain("worker-1 needs you");
  const order = app.texts("id:inbox-list").join("|");
  expect(order.indexOf("NEEDS YOU")).toBeLessThan(order.indexOf("AWAITING APPROVAL"));

  // First row shows its actions without hover; others on hover.
  expect(app.shows("id:inbox-row-worker-1-actions")).toBe(true);
  expect(app.shows("id:inbox-row-lead-actions")).toBe(false);
  await app.hover("id:inbox-row-lead");
  expect(app.shows("id:inbox-row-lead-actions")).toBe(true);

  // Yes/No appear when the last line asks (y/n); Esc sends the key.
  await app.press("id:hook-text-w1");
  await app.waitFor("id:inbox-row-worker-1-yes");
  await app.press("id:inbox-row-worker-1-esc");

  // Mark read clears the dot.
  await app.press("id:inbox-row-worker-1-read");
  expect(app.shows("id:inbox-row-worker-1-unread")).toBe(false);

  // Approve the task row.
  await app.hover("id:inbox-row-api-auth");
  await app.press("id:inbox-row-api-auth-approve");
  await app.waitUntil(() => !app.shows("id:inbox-row-api-auth"));

  // Click opens the agent as a tab item.
  await app.press("id:inbox-row-worker-2");
  expect(app.texts("id:opened").join(" ")).toContain("agent:devbox:");
  expect(app.texts("id:opened").join(" ")).toContain("worker-2");

  // Done → toast and done badge.
  await app.press("id:hook-done-w2");
  await app.waitFor("id:inbox-toast-worker-2");
  await app.waitFor("id:inbox-count-done");
  await app.press("id:inbox-toast-worker-2-close");
  expect(app.shows("id:inbox-toast-worker-2")).toBe(false);
});

test("phone: two-line rows and swipe actions", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:inbox-row-worker-1");
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-row-worker-1-unread");
  // Swipe right (short): mark read.
  await app.drag("id:inbox-row-worker-1", { x: 100 });
  await app.waitUntil(() => !app.shows("id:inbox-row-worker-1-unread"));
  // Swipe right again: unread.
  await app.drag("id:inbox-row-worker-1", { x: 100 });
  await app.waitFor("id:inbox-row-worker-1-unread");
  // Swipe right (long): pinned above every bucket.
  await app.drag("id:inbox-row-worker-2", { x: 220 });
  await app.waitFor("id:inbox-section-pinned");
  const order = app.texts("id:inbox-list").join("|");
  expect(order.indexOf("PINNED")).toBeLessThan(order.indexOf("NEEDS YOU"));
  // Swipe left (long) on the agent whose task awaits approval: approve.
  await app.drag("id:inbox-row-worker-2", { x: -220 });
  await app.waitUntil(() => !app.shows("id:inbox-row-api-auth"));
  // Tap opens the pane.
  await app.press("id:inbox-row-lead");
  expect(app.texts("id:opened").join(" ")).toContain("lead");
});

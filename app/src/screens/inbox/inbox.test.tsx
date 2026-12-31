// Inbox over the mock store: buckets, unread, desktop hover actions, mobile swipes. Toasts are the shell's (shell/shell.test.tsx).
import { expect, open, test } from "nsh/test";
import { isChromeLine, previewLine } from "./model";

const ENTRY = "./inbox.entry.tsx";

test("desktop: grouped rows, hover actions, open, approve", async () => {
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

  // worker-1 starts needing you: NEEDS YOU section on top, count badge, unread dot.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-section-needs");
  expect(app.texts("id:inbox-count-needs").join("")).toContain("1");
  expect(app.shows("id:inbox-row-worker-1-unread")).toBe(true);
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

  // Done → done badge.
  await app.press("id:hook-done-w2");
  await app.waitFor("id:inbox-count-done");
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

// A Claude Code screen as pane_read returns it on the real host (REPORT.txt).
const CLAUDE_SCREEN = [
  "> hello",
  "",
  "● Hi! The calculator tests pass. What should I work on next?",
  "",
  "✻ Cogitating… (3s · esc to interrupt)",
  "╭──────────────────────────────────────────────╮",
  "│ >                                            │",
  "╰──────────────────────────────────────────────╯",
  "  ⏵⏵ bypass permissions on (shift+tab to cycle)",
  "  ✗ Auto-update failed · Try claude doctor",
  "",
].join("\n");

test("preview skips harness chrome and prefers the agent's last message", () => {
  expect(previewLine(CLAUDE_SCREEN)).toBe("Hi! The calculator tests pass. What should I work on next?");
  for (const l of ["⏵⏵ bypass permissions on", "❯", "╰────╯", "│ > │", "✻ Thinking… (esc to interrupt)", "⠋ Working...", "Auto-update failed"]) {
    expect(isChromeLine(l)).toBe(true);
  }
  expect(isChromeLine("● Done.")).toBe(false);
  // A question with no bullet still wins over chrome.
  expect(previewLine("Run the migration now?\n❯ \n  ? for shortcuts\n")).toBe("Run the migration now?");
  // codex bullet; plain output falls back to the last non-chrome line.
  expect(previewLine("• Patched src/a.ts\n› \n")).toBe("Patched src/a.ts");
  expect(previewLine("$ make\nbuild ok\n")).toBe("build ok");
  expect(previewLine("worker-1: allow rm -rf build/? (y/n)\n")).toBe("worker-1: allow rm -rf build/? (y/n)");
  expect(previewLine(undefined)).toBe("");
});

test("desktop: the row's preview line is the agent's message, not the status bar", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:inbox-row-worker-1");
  await app.press("id:hook-claude-w1");
  await app.waitUntil(() => app.texts("id:inbox-row-worker-1-detail").join("").includes("calculator tests pass"));
  expect(app.texts("id:inbox-row-worker-1-detail").join("")).not.toContain("bypass");
});

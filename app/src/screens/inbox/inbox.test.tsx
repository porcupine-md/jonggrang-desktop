// Inbox v3 over the mock store: grouped cards, unread, desktop split + hover actions, mobile swipes. Toasts are the shell's (shell/shell.test.tsx).
import { expect, open, test } from "nsh/test";
import { agentSummary, isChromeLine, previewLine, usageLabel } from "./model";

const ENTRY = "./inbox.entry.tsx";

test("desktop: grouped cards, selected pane, hover actions, open, approve", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:inbox-row-worker-1");
  expect(app.shows("id:screen-inbox")).toBe(true);
  expect(app.texts("id:inbox-title").join("")).toBe("Inbox");
  expect(app.texts("id:inbox-subtitle").join("")).toContain("devbox");
  expect(app.texts("id:inbox-subtitle").join("")).toContain("agents");
  expect(app.shows("id:inbox-section-working")).toBe(true);
  expect(app.shows("id:inbox-section-done")).toBe(true); // api-auth: gate passed, waiting for approval
  expect(app.shows("id:inbox-section-idle")).toBe(true);
  expect(app.shows("id:inbox-calm")).toBe(true);
  // Card order: done before working before idle; idle starts collapsed.
  const all = app.texts("id:inbox-list").join("|");
  expect(all.indexOf("Done")).toBeLessThan(all.indexOf("Working"));
  expect(all.indexOf("Working")).toBeLessThan(all.indexOf("Idle"));
  expect(app.shows("id:inbox-card-idle")).toBe(false);
  await app.press("id:inbox-section-idle");
  await app.waitFor("id:inbox-card-idle");
  expect(app.texts("id:inbox-row-api-auth-detail").join("")).toContain("waiting for approval");

  // The right side shows the selected agent's pane.
  await app.waitFor("id:inbox-pane");
  await app.waitFor("id:screen-panes");

  // Select lead: its pane shows at the right (and is marked seen there).
  await app.press("id:inbox-row-lead");
  // worker-1 starts needing you: Needs you card on top, the top row expands, unread dot.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-section-needs");
  expect(app.texts("id:inbox-section-needs-count").join("")).toBe("1");
  expect(app.shows("id:inbox-row-worker-1-unread")).toBe(true);
  expect(app.shows("id:inbox-row-worker-1-question")).toBe(true);
  expect(app.shows("id:inbox-calm")).toBe(false);
  const order = app.texts("id:inbox-list").join("|");
  expect(order.indexOf("Needs you")).toBeLessThan(order.indexOf("Done"));

  // Actions only on the selected or hovered row; mark unread / read toggles the dot.
  expect(app.shows("id:inbox-row-lead-actions")).toBe(true);
  await app.press("id:inbox-row-lead-read");
  await app.waitFor("id:inbox-row-lead-unread");
  await app.press("id:inbox-row-lead-read");
  await app.waitUntil(() => !app.shows("id:inbox-row-lead-unread"));

  // The expanded card never shows the hover actions or the model meta, hovered or selected
  // (REPORT.md 10: they squeezed the title); line 2 says how long it waits.
  await app.hover("id:inbox-row-worker-1");
  expect(app.shows("id:inbox-row-worker-1-actions")).toBe(false);
  await app.press("id:inbox-row-worker-1");
  await app.waitUntil(() => !app.shows("id:inbox-row-worker-1-unread"));
  expect(app.shows("id:inbox-row-lead-actions")).toBe(false);
  expect(app.shows("id:inbox-row-worker-1-actions")).toBe(false);
  expect(app.texts("id:inbox-row-worker-1-detail").join("")).toMatch(/^waiting/);

  // Yes/No appear in the expanded card when the last line asks (y/n).
  await app.press("id:hook-text-w1");
  await app.waitFor("id:inbox-row-worker-1-yes");
  expect(app.texts("id:inbox-row-worker-1-question-text").join("")).toContain("(y/n)");
  expect(app.shows("id:inbox-row-worker-1-open-pane")).toBe(true);


  // Approve the task row.
  await app.hover("id:inbox-row-api-auth");
  await app.press("id:inbox-row-api-auth-approve");
  await app.waitUntil(() => !app.shows("id:inbox-row-api-auth"));

  // A click selects; Open opens the agent as a tab.
  await app.press("id:inbox-row-worker-2");
  expect(app.texts("id:opened").join(" ")).not.toContain("worker-2");
  await app.press("id:inbox-row-worker-2-open");
  expect(app.texts("id:opened").join(" ")).toContain("agent:devbox:");
  expect(app.texts("id:opened").join(" ")).toContain("worker-2");

  // Done (unseen) → Done card with a blue dot; Mark read (mark_seen) makes it idle.
  await app.press("id:inbox-row-worker-1");
  await app.press("id:hook-done-w2");
  await app.waitFor("id:inbox-row-worker-2-unread");
  await app.hover("id:inbox-row-worker-2");
  await app.press("id:inbox-row-worker-2-read");
  await app.waitUntil(() => !app.shows("id:inbox-row-worker-2-unread"));
  const after = app.texts("id:inbox-list").join("|");
  expect(after.indexOf("Idle")).toBeLessThan(after.indexOf("worker-2"));

  // A newer needs-you agent takes the expanded card; worker-1 is a plain row again: Esc on hover.
  await app.press("id:hook-block-w2");
  await app.waitFor("id:inbox-row-worker-2-question");
  expect(app.shows("id:inbox-row-worker-1-question")).toBe(false);
  await app.hover("id:inbox-row-worker-1");
  await app.press("id:inbox-row-worker-1-esc");
  expect(app.texts("id:inbox-row-worker-1-detail").join("")).toContain("(y/n)");
});

test("desktop: every row shows an age (seen status change, else team_status last_seen)", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:inbox-row-worker-1");
  // A status change this client saw: "now".
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-row-worker-1-age");
  expect(app.texts("id:inbox-row-worker-1-age").join("")).toBe("now");
  // The host's last_seen (Unix seconds) ages the rest; the task row takes its assignee's.
  await app.press("id:hook-seen");
  await app.press("id:inbox-section-idle");
  await app.waitFor("id:inbox-row-lead-age");
  expect(app.texts("id:inbox-row-lead-age").join("")).toBe("4m");
  expect(app.texts("id:inbox-row-api-auth-age").join("")).toBe("4m");
  expect(app.texts("id:inbox-row-worker-1-age").join("")).toBe("now");
  // A host confirm row ages from when it showed.
  await app.press("id:hook-confirm-w2");
  await app.waitFor("id:inbox-confirm-c1-age");
  expect(app.texts("id:inbox-confirm-c1-age").join("")).toBe("now");
});

test("desktop: host confirms, notify toasts and the typed agent summary", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:inbox-row-worker-1");

  // host.confirm_pending on worker-2's pane: a row in Needs you, and worker-2 needs you.
  await app.press("id:hook-confirm-w2");
  await app.waitFor("id:inbox-confirms");
  expect(app.texts("id:inbox-confirms").join(" ")).toContain("Host confirm: pane_send");
  expect(app.texts("id:inbox-confirms").join(" ")).toContain("Waiting for confirm on devbox: pane_send");
  await app.waitFor("id:inbox-section-needs");
  expect(app.texts("id:inbox-row-worker-2-question-text").join("")).toContain("waiting for confirm on host");
  await app.press("id:hook-resolve-w2");
  await app.waitUntil(() => !app.shows("id:inbox-confirms"));
  expect(app.shows("id:inbox-section-needs")).toBe(false);

  // host.notify: shown until dismissed.
  await app.press("id:hook-notify");
  await app.waitFor("id:inbox-notices");
  expect(app.texts("id:inbox-notices").join(" ")).toContain("Build done");
  expect(app.texts("id:inbox-notices").join(" ")).toContain("all green");
  await app.press("id:inbox-notices-dismiss");
  await app.waitUntil(() => !app.shows("id:inbox-notices"));

  // AgentSummary: harness icon; no model name or usage on the row (REPORT v3b item 10: the mockup has none).
  await app.press("id:hook-summary-w1");
  await app.waitFor("id:inbox-row-worker-1-harness");
  expect(app.texts("id:inbox-row-worker-1-harness").join("")).toBe("C");
  expect(app.shows("id:inbox-row-worker-1-meta")).toBe(false);
  expect(app.texts("id:inbox-list").join(" ")).not.toContain("sonnet-5-5");
});

test("desktop: a confirm pending before the Inbox mounts shows at once, once", async () => {
  const app = await open("./inbox-late.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:hook-confirm");
  // The store receives the confirm while no Inbox exists yet (first event batch after connect).
  await app.waitFor("id:online");
  await app.press("id:hook-confirm");
  await app.waitUntil(() => Number(app.texts("id:received").join("")) > 0);
  expect(app.shows("id:inbox-confirms")).toBe(false);

  // Mount: the banner is there right away, from the replayed buffer, with one row.
  await app.press("id:hook-mount");
  await app.waitFor("id:screen-inbox");
  expect(app.shows("id:inbox-confirms")).toBe(true);
  expect(app.texts("id:inbox-confirms").join(" ")).toContain("pane_send");
  expect(app.count("id:inbox-confirm-c9")).toBe(1);

  // The host repeats it live: still one row.
  await app.press("id:hook-confirm");
  await app.waitUntil(() => Number(app.texts("id:received").join("")) > 1);
  expect(app.count("id:inbox-confirm-c9")).toBe(1);
});

test("desktop: a confirm pending before connect is seeded and shown once", async () => {
  const app = await open("./inbox-seed.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  // No event carries it: the store seeds it from pending_confirms on connect.
  await app.waitFor("id:inbox-confirm-c0");
  expect(app.count("id:inbox-confirm-c0")).toBe(1);
  expect(app.texts("id:inbox-confirms").join(" ")).toContain("Waiting for confirm on devbox: pane_send");
  // Same as a live one: worker-2's row needs you.
  expect(app.texts("id:inbox-row-worker-2-question-text").join("")).toContain("waiting for confirm on host");

  // The host repeats it live: still one row.
  await app.press("id:hook-repeat");
  await app.waitUntil(() => Number(app.texts("id:received").join("")) > 0);
  expect(app.count("id:inbox-confirm-c0")).toBe(1);

  // Resolved live, then a reset re-seeds: it stays gone.
  await app.press("id:hook-resolve");
  await app.waitUntil(() => !app.shows("id:inbox-confirms"));
  await app.press("id:hook-reset");
  await app.waitFor("id:inbox-row-worker-1");
  await app.press("id:inbox-section-idle");
  await app.waitFor("id:inbox-row-worker-2");
  expect(app.shows("id:inbox-confirm-c0")).toBe(false);
});

test("phone: large title, Jump to…, grouped cards and swipe actions", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:inbox-row-worker-1");
  expect(app.shows("id:inbox-pane")).toBe(false);
  expect(app.shows("id:inbox-card-working")).toBe(true);
  // REPORT v3b D: the gear sits beside the large title (as on Machines), not on a row of its own;
  // "Mark all read" is a small text button on the subtitle line, below the title.
  const title = app.layout("id:inbox-title")!;
  const gear = app.layout("id:mobile-settings")!;
  expect(Math.abs(title.y + title.height / 2 - (gear.y + gear.height / 2))).toBeLessThan(4);
  await app.press("id:mobile-settings");
  expect(app.texts("id:opened").join(" ")).toContain("settings");
  await app.press("id:inbox-search");
  expect(app.texts("id:opened").join(" ")).toContain("palette");
  await app.press("id:inbox-section-idle");
  await app.waitFor("id:inbox-row-worker-2");
  await app.press("id:hook-block-w1");
  await app.waitFor("id:inbox-row-worker-1-unread");
  await app.waitFor("id:inbox-mark-all");
  const mark = app.layout("id:inbox-mark-all")!;
  expect(mark.height).toBeLessThanOrEqual(22);
  expect(mark.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
  // Swipe right (short): mark read.
  await app.drag("id:inbox-row-worker-1", { x: 100 });
  await app.waitUntil(() => !app.shows("id:inbox-row-worker-1-unread"));
  // Swipe right again: unread.
  await app.drag("id:inbox-row-worker-1", { x: 100 });
  await app.waitFor("id:inbox-row-worker-1-unread");
  // Swipe right (long): pinned above every card.
  await app.drag("id:inbox-row-worker-2", { x: 220 });
  await app.waitFor("id:inbox-section-pinned");
  const order = app.texts("id:inbox-list").join("|");
  expect(order.indexOf("Pinned")).toBeLessThan(order.indexOf("Needs you"));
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

test("agentSummary reads 0.48 fields; usageLabel", () => {
  const a = agentSummary({ id: "a2", name: "w", kind: "pi", usage: { input: 900, output: 200 }, task: "t1", model: 3 });
  expect(a.harness).toBe("pi");
  expect(a.task).toBe("t1");
  expect(a.model).toBe(null);
  expect(a.usage?.tokens).toBe(1100);
  expect(usageLabel(a.usage)).toBe("1k tok");
  expect(usageLabel({ tokens: 2_500_000, cost_usd: 12.5 })).toBe("2.5M tok · $12.50");
  expect(usageLabel(null)).toBe("");
});

// The task drawer (§3.4): the pure model, then the drawer over the v4 mock host:
// open / esc / scrim, head and check strip, tabs, comments on diff lines (hover
// "+ comment", C), the review footer (Send, Reject ⇧⌘R, Approve ⌘⏎), gate log
// failures and R retry.
import { expect, open, test } from "nsh/test";
import {
  activityLines,
  approveRule,
  checkStrip,
  commentsPrompt,
  diffTotals,
  drawerState,
  gateEmptyText,
  gateSourceText,
  gateLines,
  historyLines,
  leaseRows,
  memoryNotes,
  parseUnifiedDiff,
  rejectReason,
  shortCommit,
  taskConversation,
  taskNote,
} from "./model";
import type { TranscriptItem } from "../../store";

const ENTRY = "./drawer.entry.tsx";
const DESKTOP = { width: 1440, height: 900, platform: "linux" as const };

const DIFF = [
  "diff --git a/a.rs b/a.rs",
  "--- a/a.rs",
  "+++ b/a.rs",
  "@@ -10,3 +10,3 @@ fn x",
  " one",
  "-two",
  "+TWO",
  " three",
  "diff --git a/old.rs b/new.rs",
  "rename from old.rs",
  "rename to new.rs",
  "diff --git a/img.png b/img.png",
  "Binary files a/img.png and b/img.png differ",
  "",
].join("\n");

test("model: unified diff → files with numbered lines", () => {
  const files = parseUnifiedDiff(DIFF);
  expect(files.map((f) => f.path)).toEqual(["a.rs", "new.rs", "img.png"]);
  const a = files[0];
  expect(a.additions).toBe(1);
  expect(a.deletions).toBe(1);
  expect(a.lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([
    ["hunk", null, null],
    ["ctx", 10, 10],
    ["del", 11, null],
    ["add", null, 11],
    ["ctx", 12, 12],
  ]);
  expect(files[1].from).toBe("old.rs");
  expect(files[2].binary).toBe(true);
  expect(diffTotals(files)).toEqual({ files: 3, additions: 1, deletions: 1, memory: 0 });
  expect(files.map((f) => f.status)).toEqual(["modified", "modified", "modified"]);
  expect(parseUnifiedDiff("")).toEqual([]);
  // The mock's header-less snippet still gives a file with a numbered line.
  expect(parseUnifiedDiff("diff --git a/x b/x\n+// hi\n")[0].lines[0]).toEqual({ kind: "add", text: "// hi", oldNo: null, newNo: 1 });
});

test("model: new / deleted files, memory nodes apart from the counts, the approve rule (v6 F15)", () => {
  const files = parseUnifiedDiff(
    [
      "diff --git a/tally.py b/tally.py",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/tally.py",
      "@@ -0,0 +1,2 @@",
      "+import sys",
      "+print(1)",
      "diff --git a/old.py b/old.py",
      "deleted file mode 100644",
      "--- a/old.py",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-x = 1",
      "diff --git a/.jonggrang/memory/nodes/01A.md b/.jonggrang/memory/nodes/01A.md",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/.jonggrang/memory/nodes/01A.md",
      "@@ -0,0 +1,3 @@",
      "+a",
      "+b",
      "+c",
      "",
    ].join("\n"),
  );
  expect(files.map((f) => f.status)).toEqual(["added", "deleted", "added"]);
  expect(diffTotals(files)).toEqual({ files: 2, additions: 2, deletions: 1, memory: 1 });
  expect(approveRule("approval")).toEqual({ canApprove: true, note: null });
  expect(approveRule("done").canApprove).toBe(false);
  expect(approveRule("done").note).toContain("no reviewer lane");
  expect(approveRule("running")).toEqual({ canApprove: false, note: null });
});

test("model: comments batch as one prompt with file:line refs, and as a reject reason", () => {
  const cs = [
    { id: "c2", file: "b.rs", line: 3, text: "rename " },
    { id: "c1", file: "a.rs", line: 44, text: "read it from config" },
    { id: "c3", file: "a.rs", line: 7, removed: true, text: "keep this" },
  ];
  expect(commentsPrompt("rate-limit", cs)).toBe(
    [
      "Review comments on rate-limit (3 comments). Address each, then run the gate again:",
      "- a.rs:7 (removed line): keep this",
      "- a.rs:44: read it from config",
      "- b.rs:3: rename",
    ].join("\n"),
  );
  expect(rejectReason(cs)).toBe("a.rs:7 (removed line): keep this\na.rs:44: read it from config\nb.rs:3: rename");
});

test("model: gate failures, state pill, check strip, leases, memory, activity, commit", () => {
  const g = gateLines(" PASS src/a.test.ts\n FAIL src/b.test.ts\n   ● b › rounds\nTests: 1 failed, 41 passed\nok 0 failed\ngate failed: exit 1\n");
  expect(g.map((l) => l.fail)).toEqual([false, true, true, true, false, true]);

  const approval = { task: "t", title: "T", lanes: [{ lane: "code", approved: false }, { lane: "product", approved: true }] };
  expect(drawerState({ status: "approval" }, approval)).toEqual({ label: "Review · code lane", tone: "amber", review: true, failed: false });
  expect(drawerState({ status: "review" }).failed).toBe(true);
  expect(drawerState({ status: "waiting" }).tone).toBe("violet");
  expect(drawerState({ status: "running" }).label).toBe("Doing");
  expect(drawerState(null).label).toBe("Queued");

  // BB-12: the shared task-step model: Working › Gate › Review › Done (Review runs while in approval).
  expect(checkStrip("approval").map((c) => `${c.label}:${c.state}`)).toEqual(["Working:ok", "Gate:ok", "Review:running", "Done:pending"]);
  expect(checkStrip("review").map((c) => c.state)).toEqual(["ok", "failed", "pending", "pending"]);
  expect(checkStrip("queued").every((c) => c.state === "pending")).toBe(true);
  expect(checkStrip("claimed")[0]).toEqual({ id: "work", label: "Claimed", state: "running" });

  const task = { id: "t", title: "T", paths: ["src/x/**"] };
  expect(leaseRows(task, [{ glob: "src/y/**", task: "other" }])).toEqual([{ glob: "src/x/**", holder: null }]);
  expect(leaseRows(task, [{ glob: "src/x/**", task: "t", holder: "w1" }])).toEqual([{ glob: "src/x/**", holder: "w1" }]);

  expect(memoryNotes([{ id: "m1", kind: "gotcha", title: "T", body: "B" }, { nope: 1 }])).toEqual([{ id: "m1", kind: "gotcha", title: "T", body: "B" }]);
  // A real host wraps each hit: [{ node: { id, kind, title, body } }].
  expect(memoryNotes([{ node: { id: "m2", kind: "fact", title: "W", body: "X" } }])).toEqual([{ id: "m2", kind: "fact", title: "W", body: "X" }]);
  expect(memoryNotes({ results: [{ title: "x" }] }).length).toBe(1);
  expect(memoryNotes("junk")).toEqual([]);

  const lines = activityLines("t", [
    {
      at: 5,
      events: [
        { type: "ledger", family: "review", action: "approved", kind: "review.approved", task: "t", agent: "rev" },
        { type: "ledger", family: "task", action: "claimed", kind: "task.claimed", task: "other" },
        { type: "host", what: "notify" },
      ],
    },
  ]);
  expect(lines).toEqual([{ at: 5, text: "review approved · rev", family: "review" }]);

  expect(shortCommit("a41c9e2ffff")).toBe("a41c9e2");
  expect(shortCommit("api-auth: Auth API")).toBe("api-auth: Auth API");
  expect(shortCommit(null)).toBe(null);
});

test("model: the Note is the checkpoint, else the status note; a bare commit hash is no note (v6 F14)", () => {
  const t = { id: "t", title: "T" };
  expect(taskNote({ ...t, status: "done", note: "3f2a9c1d7e" })).toBe(null);
  expect(taskNote({ ...t, status: "blocked", note: "needs the API key name" })).toEqual({ text: "needs the API key name", by: null });
  expect(taskNote({ ...t, status: "claimed", note: "3f2a9c1", checkpoint: { text: "done: lexer\nleft: emit", by: "worker-1", at: 5 } })).toEqual({
    text: "done: lexer\nleft: emit",
    by: "worker-1",
  });
  expect(taskNote({ ...t, note: "  " })).toBe(null);
  expect(taskNote(null)).toBe(null);
});

test("drawer: opens over the board, esc and the scrim close it", async () => {
  const app = await open(ENTRY, DESKTOP);
  expect(app.shows("id:task-drawer")).toBe(false);
  await app.press("id:open-running");
  await app.waitFor("id:task-drawer");
  expect(app.texts("id:drawer-title")).toEqual(["Login form"]);
  expect(app.texts("id:drawer-state")).toContain("Doing");
  expect(app.layout("id:drawer-panel")!.width).toBe(800);
  // Overview: goal, acceptance, leases.
  expect(app.texts("id:drawer-goal")).toEqual(["Build the login form."]);
  expect(app.texts("id:drawer-accept")).toEqual(["cd app && npm test"]);
  expect(app.texts("id:drawer-leases").join(" ")).toContain("src/login/**");
  // No review footer for a running task.
  expect(app.shows("id:drawer-footer")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("id:task-drawer")).toBe(false);

  await app.press("id:open-running");
  await app.waitFor("id:task-drawer");
  await app.press("id:drawer-scrim");
  expect(app.shows("id:task-drawer")).toBe(false);
  await app.press("id:open-running");
  await app.press("id:drawer-close");
  expect(app.shows("id:task-drawer")).toBe(false);
});

test("drawer: review task: head, changes, comments, send to the assignee", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:drawer-changes");
  expect(app.texts("id:drawer-state")).toContain("Review · product lane");
  expect(app.texts("id:drawer-people").join(" ")).toContain("added by lead · worker-7 wrote it");
  await app.waitFor("id:drawer-stats");
  // Memory nodes are not changed files (v6 F15): 2 files, their ±, the node apart.
  expect(app.texts("id:drawer-stats").join(" ")).toContain("2 files · +3 -1 · 1 memory node");
  // The shared CheckStrip: icons, the running review gets the spinner.
  expect(app.accessibility("id:drawer-check-review")!.label).toBe("Review: running");
  expect(app.shows("id:drawer-check-review-spinner")).toBe(true);
  expect(app.shows("id:drawer-check-gate-icon")).toBe(true);
  // Pop-out and close are icons; memory files fold into one row at the end.
  expect(app.shows("id:drawer-popout")).toBe(true);
  expect(app.texts("id:drawer-memory-fold").join(" ")).toContain("Memory (1)");
  expect(app.shows("id:drawer-file-head--jonggrang-memory-nodes-01ABC-md")).toBe(false);
  await app.press("id:drawer-memory-fold");
  await app.waitFor("id:drawer-file-head--jonggrang-memory-nodes-01ABC-md");
  expect(app.texts("id:drawer-file-status--jonggrang-memory-nodes-01ABC-md")).toContain("new");
  await app.press("id:drawer-memory-fold");
  // Footer buttons carry icons and key hints.
  expect(app.shows("id:drawer-approve-icon")).toBe(true);
  // ⌘⏎ on macOS, Ctrl+⏎ elsewhere (v5 real-host round, open item 7).
  // (The test process may not share the app's platform: accept either form, never ⌘ beside Ctrl.)
  expect(app.texts("id:drawer-approve-hint").join("")).toMatch(/^(⌘⏎|Ctrl\+⏎)$/);
  expect(app.shows("id:drawer-send-icon")).toBe(true);
  // Both files expanded (≤ 3 files); the diff lines are numbered.
  expect(app.shows("id:diff-line-src-api-auth-rs-41")).toBe(true);
  expect(app.shows("id:diff-line-src-api-auth-rs--41")).toBe(true);
  expect(app.shows("id:diff-line-src-api-lib-rs-2")).toBe(true);
  // Red / green bars on changed lines, none on context.
  expect(app.shows("id:diff-bar-add-src-api-auth-rs-41")).toBe(true);
  expect(app.shows("id:diff-bar-del-src-api-auth-rs--41")).toBe(true);
  // Collapse a file.
  await app.press("id:drawer-file-head-src-api-lib-rs");
  expect(app.shows("id:diff-line-src-api-lib-rs-2")).toBe(false);
  // The file list: collapse all, then jump to one file expands just that one.
  expect(app.texts("id:drawer-file-list").join(" ")).toContain("2 FILES");
  await app.press("id:drawer-collapse-all");
  expect(app.shows("id:diff-line-src-api-auth-rs-41")).toBe(false);
  await app.press("id:drawer-jump-src-api-lib-rs");
  await app.waitFor("id:diff-line-src-api-lib-rs-2");
  expect(app.shows("id:diff-line-src-api-auth-rs-41")).toBe(false);
  await app.press("id:drawer-expand-all");
  await app.waitFor("id:diff-line-src-api-auth-rs-41");
  // A review task takes an approve: no "done without review" note.
  expect(app.shows("id:drawer-approve-note")).toBe(false);

  // Hover a line → "+ comment" → type → add: a pending comment under the line.
  expect(app.shows("id:diff-comment-src-api-auth-rs-42")).toBe(false);
  await app.hover("id:diff-line-src-api-auth-rs-42");
  await app.press("id:diff-comment-src-api-auth-rs-42");
  await app.type("id:drawer-comment-input", "Read IDLE_SWEEP from config");
  await app.press("id:drawer-comment-save");
  expect(app.shows("id:drawer-comment-editor")).toBe(false);
  expect(app.texts("id:drawer-pending")).toContain("1 pending comment");
  expect(app.texts().join(" ")).toContain("Read IDLE_SWEEP from config");
  expect(app.texts("id:drawer-file-head-src-api-auth-rs").join(" ")).toContain("1 comment");

  // C on the focused line opens the editor.
  await app.press("id:diff-line-src-api-auth-rs-40");
  await app.keyboard.press("c");
  await app.waitFor("id:drawer-comment-editor");
  await app.type("id:drawer-comment-input", "Why 20?");
  await app.press("id:drawer-comment-save");
  expect(app.texts("id:drawer-pending")).toContain("2 pending comments");

  // Comments stay pending across close / reopen.
  await app.keyboard.press("escape");
  await app.press("id:open-review");
  await app.waitFor("id:drawer-pending");
  expect(app.texts("id:drawer-pending")).toContain("2 pending comments");

  // Send to worker-7: one prompt with file:line refs, then the batch clears.
  await app.press("id:drawer-send");
  await app.waitUntil(() => !app.shows("id:drawer-pending"));
  await app.waitUntil(() => app.texts("id:calls").join("\n").includes("agentPrompt"));
  const calls = app.texts("id:calls").join("\n");
  expect(calls).toContain("agentPrompt");
  expect(calls).toContain("src/api/auth.rs:40: Why 20?");
  expect(calls).toContain("src/api/auth.rs:42: Read IDLE_SWEEP from config");
});

test("drawer: reject with comments (⇧⌘R) sends them as the reason; approve (⌘⏎)", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:diff-line-src-api-auth-rs-41");
  // Reject needs comments.
  expect(app.enabled("id:drawer-reject")).toBe(false);
  expect(app.enabled("id:drawer-send")).toBe(false);
  await app.hover("id:diff-line-src-api-auth-rs-41");
  await app.press("id:diff-comment-src-api-auth-rs-41");
  await app.type("id:drawer-comment-input", "Keep 2.0");
  await app.press("id:drawer-comment-save");
  expect(app.enabled("id:drawer-reject")).toBe(true);
  await app.keyboard.press("mod+shift+r");
  await app.waitUntil(() => !app.shows("id:drawer-pending"));
  await app.waitUntil(() => app.texts("id:calls").join("\n").includes("reviewReject"));
  expect(app.texts("id:calls").join("\n")).toContain('reviewReject(["api-auth","src/api/auth.rs:41: Keep 2.0"])');
});

test("drawer: approve with ⌘⏎", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:drawer-approve");
  await app.keyboard.press("mod+enter");
  await app.waitUntil(() => app.texts("id:drawer-state").includes("Done"));
  await app.waitUntil(() => app.texts("id:calls").join("\n").includes("reviewApprove"));
  // A done task has no review footer, and the Changes tab says why there is no approve (v6 F15).
  expect(app.shows("id:drawer-approve")).toBe(false);
  await app.waitFor("id:drawer-approve-note");
  expect(app.texts("id:drawer-approve-note").join(" ")).toContain("no reviewer lane");
});

test("drawer: ⌘⏎ in the comment editor saves the comment and does not approve", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:diff-line-src-api-auth-rs-41");
  await app.hover("id:diff-line-src-api-auth-rs-41");
  await app.press("id:diff-comment-src-api-auth-rs-41");
  await app.type("id:drawer-comment-input", "Keep 2.0");
  await app.keyboard.press("mod+enter");
  await app.waitUntil(() => app.texts("id:drawer-pending").includes("1 pending comment"));
  expect(app.shows("id:drawer-comment-editor")).toBe(false);
  await new Promise((r) => setTimeout(r, 100));
  expect(app.texts("id:calls").join("\n")).not.toContain("reviewApprove");
  expect(app.texts("id:drawer-state")).toContain("Review · product lane");
});

test("drawer: approve with pending comments sends them to the assignee first", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:diff-line-src-api-auth-rs-41");
  await app.hover("id:diff-line-src-api-auth-rs-41");
  await app.press("id:diff-comment-src-api-auth-rs-41");
  await app.type("id:drawer-comment-input", "Keep 2.0");
  await app.press("id:drawer-comment-save");
  // The button says what happens to the pending comments.
  expect(app.texts("id:drawer-approve").join(" ")).toContain("Send 1 & approve");
  await app.press("id:drawer-approve");
  await app.waitUntil(() => app.texts("id:calls").join("\n").includes("reviewApprove"));
  const calls = app.texts("id:calls").join("\n").split("\n");
  const sent = calls.findIndex((c) => c.startsWith("agentPrompt") && c.includes("src/api/auth.rs:41: Keep 2.0"));
  const approved = calls.findIndex((c) => c.startsWith("reviewApprove"));
  expect(sent).toBeGreaterThanOrEqual(0);
  expect(sent).toBeLessThan(approved);
});

test("drawer: failed gate: log with failures highlighted, R retries", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-failed");
  await app.waitFor("id:drawer-gate");
  expect(app.texts("id:drawer-state")).toContain("Gate failed");
  expect(app.accessibility("id:drawer-check-gate")!.label).toBe("Gate: failed");
  await app.waitUntil(() => app.texts("id:drawer-gate").join("\n").includes("FAIL src/billing/invoice.test.ts"));
  // Line 3 ("FAIL …") is highlighted; line 2 ("PASS …") is not.
  expect(app.shows("id:gate-fail-3")).toBe(true);
  expect(app.shows("id:gate-fail-2")).toBe(false);
  const failing = app.texts("id:drawer-gate").filter((t) => t.includes("FAIL"));
  expect(failing.length).toBeGreaterThan(0);
  expect(app.shows("id:drawer-retry")).toBe(true);
  await app.keyboard.press("r");
  await app.waitUntil(() => app.texts("id:calls").join("\n").includes("taskRetry"), { timeout: 2000 });
});

test("drawer: tabs: conversation shows the assignee's transcript, activity, people link", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-running");
  await app.press("id:drawer-tab-conversation");
  await app.waitFor("id:drawer-conversation");
  await app.waitUntil(() => !app.shows("id:drawer-conversation-empty"), { timeout: 3000 });
  // BB-15: only the part from the claim of login-form: not the kickoff before it.
  const convo = app.texts("id:drawer-conversation").join(" ");
  expect(convo).toContain("task_next");
  expect(convo).toContain("stale build cache");
  expect(convo).not.toContain("You are worker-1");
  expect(app.shows("id:drawer-conversation-whole")).toBe(false);
  // BB-17: the comment hint is for Changes only.
  await app.press("id:drawer-tab-activity");
  expect(app.shows("id:drawer-activity")).toBe(true);
  await app.press("id:drawer-assignee");
  expect(app.texts("id:opened")).toEqual(["agent:::worker-1"]);
  expect(app.shows("id:task-drawer")).toBe(false);
  // The pop-out opens the assignee's workspace too.
  await app.press("id:open-running");
  await app.press("id:drawer-popout");
  expect(app.texts("id:opened")).toEqual(["agent:::worker-1,agent:::worker-1"]);
});

test("drawer: the comment hint shows on Changes only (BB-17)", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-review");
  await app.waitFor("id:drawer-footer");
  expect(app.texts("id:drawer-comment-hint").join("")).toContain("Hover a changed line");
  await app.press("id:drawer-tab-overview");
  expect(app.shows("id:drawer-footer")).toBe(true);
  expect(app.texts("id:drawer-comment-hint").join("")).not.toContain("Hover");
  await app.press("id:drawer-tab-gate");
  expect(app.texts("id:drawer-comment-hint").join("")).not.toContain("Hover");
});

test("model: gate log empty states never show the raw host error (BB-14)", () => {
  expect(gateEmptyText("Not found: no gate log for task hello-txt", "done")).toBe("The gate passed. The host keeps no log for this run.");
  expect(gateEmptyText("no gate log for task x", "approval")).toContain("gate passed");
  expect(gateEmptyText("no gate log for task x", "running", true)).toContain("gate passed");
  expect(gateEmptyText("no gate log for task x", "running")).toContain("has not run yet");
  expect(gateEmptyText("no gate log for task x", "review")).toContain("failed");
  expect(gateEmptyText("unsupported: gate_log", "done")).toContain("0.49");
  expect(gateEmptyText(null, "queued")).toContain("has not run yet");
  expect(gateEmptyText("Disconnected", "done")).toBe("The gate log could not be read: Disconnected");
});

test("model: the drawer conversation is the part from the claim to task_done (BB-15)", () => {
  const tool = (name: string, output: string[] = []): TranscriptItem => ({ type: "tool", name, output });
  const items: TranscriptItem[] = [
    { type: "user", text: "You are worker-1, a claude worker in a jonggrang team." },
    tool("mcp__jonggrang__task_next", ["No task ready"]),
    { type: "user", text: "There is a ready task for you: call task_next." },
    tool("mcp__jonggrang__task_next", ["Claimed task login-form."]),
    { type: "assistant", text: "Working on it." },
    tool("jonggrang - task_done (MCP)", ["Gate passed."]),
    { type: "assistant", text: "Done." },
    { type: "user", text: "There is a ready task for you: call task_next." },
    tool("mcp__jonggrang__task_next", ["Claimed task login-form-2."]),
    tool("mcp__jonggrang__task_done", ["Gate passed."]),
  ];
  const got = taskConversation(items, "login-form");
  expect(got.found).toBe(true);
  expect(got.items.map((i) => ("text" in i ? i.text : (i as { output: string[] }).output[0]))).toEqual(["Claimed task login-form.", "Working on it.", "Gate passed.", "Done."]);
  // The other task (a prefix match must not count).
  expect(taskConversation(items, "login-form-2").items.length).toBe(2);
  // Still working: up to the end.
  expect(taskConversation(items.slice(0, 5), "login-form").items.length).toBe(2);
  // A resume prompt counts as a claim of the task.
  expect(taskConversation([{ type: "user", text: "▶ resume login-form: t2 is done" }, { type: "assistant", text: "ok" }], "login-form").found).toBe(true);
  // No claim in the scrollback: the whole session, not found.
  const none = taskConversation(items, "search");
  expect(none.found).toBe(false);
  expect(none.items.length).toBe(items.length);
});

test("model: activity history from the claim, gate and commit (BB-16)", () => {
  const meta = { claimedAt: 1_000_000, claimedBy: "worker-1", doneAt: null, commit: "a1b2c3d4e5f6" };
  const lines = historyLines(meta, { passed: true, at: 1_500, summary: null });
  expect(lines.map((l) => l.text)).toEqual(["task claimed · worker-1", "gate passed", "committed a1b2c3d"]);
  expect(lines[0].at).toBe(1_000_000);
  // Lines from the first live event on are left to the live events.
  expect(historyLines(meta, { passed: true, at: 1_500 }, 1_200_000).map((l) => l.text)).toEqual(["task claimed · worker-1"]);
  expect(historyLines({ claimedAt: null, claimedBy: null, doneAt: null, commit: null }, null)).toEqual([]);
  expect(historyLines({ ...meta, commit: null }, { passed: false, at: 2_000, summary: "2 tests failed" }).map((l) => l.text)).toEqual(["task claimed · worker-1", "gate failed · 2 tests failed"]);
});

test("model: gate log source caption (0.53 ledger fallback)", () => {
  expect(gateSourceText({ path: ".jonggrang/gates/t.log", truncated: false })).toBeNull();
  expect(gateSourceText({ path: ".jonggrang/gates/t.log", truncated: true })).toBe("Showing the end of .jonggrang/gates/t.log");
  expect(gateSourceText({ path: null, truncated: false, source: "ledger", run: "isolated", exit: "exit code 101" })).toBe("The last gate output the host kept in its ledger (isolated, exit code 101): the log file is gone.");
  expect(gateSourceText({ path: null, truncated: true, source: "ledger" })).toBe("The end of the last gate output the host kept in its ledger: the log file is gone.");
});

test("drawer: a gate run elsewhere shows the ledger's copy (0.53)", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:open-ledger");
  await app.waitFor("id:drawer-gate");
  await app.waitUntil(() => app.texts("id:drawer-gate").join("\n").includes("limit::burst ... FAILED"));
  expect(app.texts("id:drawer-gate-source").join("")).toContain("kept in its ledger (isolated, exit code 101)");
  expect(app.shows("id:drawer-gate-empty")).toBe(false);
});

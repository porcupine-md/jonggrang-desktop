// v4 agent workspace (design/v4-SPEC.md §3.1-3.2) over MockBackend.v4():
// header, conversation from the transcript, approval card keys, queued chip,
// composer, right rail, Terminal tab with the prompt bar, split.
import { expect, open, test } from "nsh/test";
import {
  answerButtons,
  changedFiles,
  railSteps,
  mentionQuery,
  mentionsOf,
  onlyRaw,
  shownItems,
  systemPrompt,
  toolMeta,
} from "../agent";
import type { NeedsInput, TranscriptItem } from "../../store";

const ENTRY = "./workspace.entry.tsx";
const DESK = { width: 1440, height: 900, platform: "linux" as const };
type App = Awaited<ReturnType<typeof open>>;
const calls = (app: App) => app.texts("id:calls").join("\n");
const opened = (app: App) => app.texts("id:opened").join(" ");

test("model: density, tool meta, mentions, diff stat, checks", () => {
  const items: TranscriptItem[] = [
    { type: "user", text: "go" },
    { type: "tool", name: "jonggrang - task_next (MCP)", output: ["Claimed task login-form."] },
    { type: "tool", name: "Read", target: "src/a.ts", output: [], lines: 212 },
    { type: "tool", name: "Bash", target: "npm test", output: ["FAIL x", "Tests 6 failed | 18 passed"], exit_code: 1, elapsed: "4.1s" },
    { type: "assistant", text: "done" },
    { type: "status", text: "", working: true, elapsed: "63s" },
  ];
  const normal = shownItems(items, "normal");
  expect(normal.map((s) => s.kind)).toEqual(["user", "divider", "tool", "tool", "assistant", "status"]);
  const bash = normal[3];
  expect(bash.kind === "tool" && bash.expanded && bash.failed).toBe(true);
  // Summary drops the successful Read but keeps the failed Bash.
  expect(shownItems(items, "summary").filter((s) => s.kind === "tool").length).toBe(1);
  expect(toolMeta(items[3] as never)).toBe("exit 1 · 6 failed · 4.1s");
  expect(toolMeta(items[2] as never)).toBe("212 lines");
  expect(toolMeta({ type: "tool", name: "Edit", output: [], added: 24, removed: 6 })).toBe("+24 −6");
  expect(mentionsOf("check @src/a.ts and @b.ts @src/a.ts")).toEqual(["src/a.ts", "b.ts"]);
  expect(mentionQuery("look at @src/lo")).toBe("src/lo");
  expect(mentionQuery("mail me@x")).toBe(null);
  expect(changedFiles("diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n+a\n+b\n-c\ndiff --git a/y.ts b/y.ts\nnew file mode 100644\n+z\n")).toEqual([
    { path: "x.ts", status: "M", added: 2, removed: 1 },
    { path: "y.ts", status: "A", added: 1, removed: 0 },
  ]);
  expect(railSteps("review").map((s) => s.state)).toEqual(["ok", "failed", "pending", "pending"]);
  expect(railSteps("approval").find((s) => s.id === "review")!.state).toBe("running");
});

test("model: hook-injected prompts are system cards, not the user's; an empty transcript is not 'only raw'", () => {
  expect(systemPrompt('[Link: 2 message(s) received]\n\nFrom "jonggrang":\nworker-1 left')).toEqual({ title: "2 messages", text: 'From "jonggrang":\nworker-1 left' });
  expect(systemPrompt("[jonggrang] board update:\n- ✔ v4-shell done")?.title).toBe("board update");
  expect(systemPrompt("Task v4-store (v4 store: one status model) passed its gate and awaits your review. See its change")?.title).toBe("Review request");
  expect(systemPrompt("▶ resume t3: t1 is done")?.title).toBe("Resume");
  expect(systemPrompt("<system-reminder>be brief</system-reminder>")).toEqual({ title: "System", text: "be brief" });
  expect(systemPrompt("You are worker-1, a claude worker in a jonggrang team. Loop: call task_next")?.title).toBe("kickoff");
  expect(systemPrompt("please fix the [Link: 1 message(s) received] parsing")).toBe(null);
  const shown = shownItems([{ type: "user", text: "[Link: 1 message(s) received]\n\nFrom \"worker-3\":\nFYI" }, { type: "user", text: "go" }], "normal");
  expect(shown.map((s) => s.kind)).toEqual(["system", "user"]);
  expect(onlyRaw([])).toBe(false);
  expect(onlyRaw([{ type: "raw", text: "x" }])).toBe(true);
});

test("approval buttons: Deny (esc) first, the first yes amber, exact keys", () => {
  const n: NeedsInput = {
    kind: "permission",
    title: "Bash command",
    question: "Do you want to proceed?",
    command: "rm -rf target/",
    options: [
      { key: "1", label: "Yes" },
      { key: "2", label: "Yes, and don't ask again for rm commands in /x" },
      { key: "3", label: "No, and tell Claude what to do differently (esc)" },
    ],
    raw_box: "",
  };
  expect(answerButtons(n)).toEqual([
    { key: "Escape", label: "Deny", hint: "esc", role: "deny" },
    { key: "2", label: "Always allow rm", hint: "2", role: "other", allows: ["rm"] },
    { key: "1", label: "Allow once", hint: "1", role: "once" },
  ]);
});

test("desktop: header, conversation from the transcript, approval card sends the exact key", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:agent-workspace");
  expect(app.texts("id:workspace-name")).toContain("worker-1");
  expect(app.texts("id:workspace-task").join(" ")).toContain("login-form");
  // v5: the pill is text only, no glyph.
  await app.waitUntil(() => app.texts("id:workspace-status").join("") === "Needs you");
  expect(app.shows("id:workspace-task-icon")).toBe(true);
  expect(app.shows("id:tab-conversation-icon")).toBe(true);
  // The transcript: the user prompt, the claim divider, assistant text, the Bash card.
  await app.waitFor("id:tx-user");
  expect(app.shows("id:tx-divider")).toBe(true);
  expect(app.shows("id:tx-assistant")).toBe(true);
  // The permission box as the approval card.
  await app.waitFor("id:approval-card");
  expect(app.texts("id:approval-title").join("")).toBe("worker-1 wants to run a command");
  expect(app.texts("id:approval-command").join("")).toContain("rm -rf target/ node_modules/.cache");
  expect(app.shows("id:approval-raw")).toBe(false);
  expect(app.shows("id:approval-icon")).toBe(true);
  // The mock pane has no cwd, so the reason line stands alone (a real pane appends "· cwd ~/…").
  expect(app.texts("id:approval-reason").join("")).toBe("Clear the stale build cache before re-running the login tests");
  await app.press("id:approval-raw-toggle");
  expect(app.shows("id:approval-raw")).toBe(true);
  await app.press("id:approval-1");
  await app.waitUntil(() => calls(app).includes('paneKeys["w1:p2",["1"]]'));
  // The task chip opens the drawer.
  await app.press("id:workspace-task");
  expect(opened(app)).toContain("task:login-form::");
});

test("desktop: right rail with the task, checks, changed files, leases and lease requests", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:agent-rail");
  expect(app.texts("id:rail-task-title").join("")).toBe("Login form");
  await app.waitFor("id:rail-gate");
  expect(app.texts("id:rail-gate").join(" ")).toContain("cd app && npm test");
  expect(app.texts("id:rail-leases").join(" ")).toContain("src/login/**");
  await app.press("id:hook-lease-request");
  await app.waitFor("id:lease-request");
  expect(app.texts("id:lease-request").join(" ")).toContain("worker-3");
  await app.press("id:lease-release");
  // worker-1 waits on a prompt box, so the ask is queued (sent once it is free).
  await app.waitUntil(() => app.texts("id:queued-text").join("").includes("Release it with lease_release"));
  await app.waitUntil(() => !app.shows("id:lease-request"));
  // The rail toggles.
  await app.press("id:workspace-rail");
  expect(app.shows("id:agent-rail")).toBe(false);
  await app.press("id:workspace-rail");
  expect(app.shows("id:agent-rail")).toBe(true);
});

test("desktop: a failed gate offers Send failure to agent and Log", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-4");
  await app.waitFor("id:rail-gate-failed");
  expect(app.texts("id:rail-gate-failed").join(" ")).toContain("fail");
  await app.press("id:rail-gate-log");
  expect(opened(app)).toContain("task:billing:gate:");
  await app.press("id:rail-send-failure");
  await app.waitUntil(() => calls(app).includes('agentPrompt["worker-4","The gate of billing failed'));
});

test("desktop: busy agent queues the message as a chip; Edit, Remove, Send now; Stop sends esc", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-3");
  await app.waitUntil(() => app.texts("id:workspace-status").join("").includes("Working"));
  await app.waitFor("id:composer-stop");
  await app.type("id:composer-input", "use the shared Checkbox");
  await app.press("id:composer-send");
  await app.waitFor("id:queued-chip");
  expect(app.texts("id:queued-text").join("")).toContain("use the shared Checkbox");
  expect(calls(app)).not.toContain("agentPrompt");
  await app.press("id:queued-edit");
  await app.waitUntil(() => !app.shows("id:queued-chip"));
  await app.press("id:composer-send");
  await app.waitFor("id:queued-chip");
  await app.press("id:queued-send");
  await app.waitUntil(() => calls(app).includes('agentPrompt["worker-3","use the shared Checkbox"'));
  await app.press("id:composer-stop");
  await app.waitUntil(() => calls(app).includes('paneKeys["w1:p4",["Escape"]]'));
});

test("desktop: @ picks a file as a chip; a refused prompt shows the error", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-lead");
  await app.waitFor("id:composer-input");
  await app.type("id:composer-input", "look at @");
  await app.waitFor("id:composer-picker");
  const first = "package.json";
  await app.waitFor(`id:composer-pick-${first}`);
  await app.press(`id:composer-pick-${first}`);
  await app.waitFor("id:composer-chips");
  expect(app.texts("id:composer-chips").join("")).toContain(`@${first}`);
  await app.press("id:hook-fail-prompt");
  await app.press("id:composer-send");
  await app.waitFor("id:composer-error");
});

test("desktop: with worker-1's permission box up, a slash command or Type never reaches the pane", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-card");
  await app.type("id:composer-input", "/help");
  await app.press("id:composer-send");
  await app.waitFor("id:composer-error");
  expect(app.texts("id:composer-error").join("")).toContain("answer its prompt first");
  await app.press("id:tab-terminal");
  await app.waitFor("id:workspace-terminal");
  await app.type("id:composer-input", "/help");
  await app.press("id:composer-type");
  await app.waitFor("id:composer-error");
  expect(calls(app)).not.toContain("paneSend");
});

test("desktop: only raw output shows the Live terminal notice; its link opens the Terminal tab", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-lead");
  await app.press("id:hook-raw");
  await app.waitFor("id:live-terminal-notice");
  await app.press("id:live-terminal-link");
  await app.waitFor("id:workspace-terminal");
  // Remembered per agent: worker-1 still opens on Conversation, lead on Terminal.
  await app.press("id:pick-worker-1");
  await app.waitFor("id:conversation");
  await app.press("id:pick-lead");
  await app.waitFor("id:workspace-terminal");
});

test("desktop: a [Link] prompt from a hook draws as a jonggrang card, not a You bubble", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-lead");
  await app.press("id:hook-link");
  await app.waitFor("id:tx-system");
  expect(app.texts("id:tx-system-title").join("")).toBe("1 message");
  expect(app.shows("id:tx-user")).toBe(false);
  expect(app.shows("id:live-terminal-notice")).toBe(false);
});

test("desktop: Terminal tab frames the live pane; the prompt bar sends keys; ⌘⏎ Type goes to the pane", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:tab-terminal");
  await app.press("id:tab-terminal");
  await app.waitFor("id:workspace-terminal");
  expect(app.shows("id:pane")).toBe(true);
  await app.waitFor("id:prompt-bar");
  await app.press("id:prompt-bar-deny");
  await app.waitUntil(() => calls(app).includes('paneKeys["w1:p2",["Escape"]]'));
  // The mock's box stays up, so Type goes to an idle agent (lead): no box, straight into its pane.
  await app.press("id:pick-lead");
  await app.press("id:tab-terminal");
  await app.waitFor("id:workspace-terminal");
  await app.type("id:composer-input", "/compact");
  await app.press("id:composer-type");
  await app.waitUntil(() => /paneSend\["[^"]+","\/compact",true\]/.test(calls(app)));
  await app.press("id:tab-conversation");
  await app.waitFor("id:conversation");
});

test("desktop: split of two with a blue focus; maximise and close", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:workspace-split");
  await app.press("id:workspace-split");
  await app.press("label:worker-3");
  await app.waitFor("id:split-status");
  expect(app.texts("id:workspace-name")).toEqual(["worker-1", "worker-3"]);
  expect(app.texts("id:split-team").join("")).toContain("working");
  expect(app.shows("id:agent-rail")).toBe(false);
  expect(app.texts("id:split-key-split").join("")).toContain("split");
  expect(app.texts("id:split-key-focus").join("")).toContain("move focus");
  await app.press("id:split-close >> nth=1");
  await app.waitUntil(() => !app.shows("id:split-status"));
  expect(app.shows("id:agent-panel")).toBe(true);
});

test("desktop: read-only hides the composer and the approval card", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-card");
  await app.press("id:hook-readonly");
  await app.waitUntil(() => !app.shows("id:composer"));
  expect(app.shows("id:approval-card")).toBe(false);
});

test("perf C3: the Conversation tab neither streams nor polls the pane at 4 Hz; the Terminal tab streams it", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:conversation");
  await app.waitFor("id:tx-user");
  await new Promise((r) => setTimeout(r, 1500));
  const lines = () => app.texts("id:reads").join("\n").split("\n");
  // No live feed of worker-1's pane behind the conversation (it used to poll 400 lines at 4 Hz).
  expect(lines().filter((c) => c.startsWith('paneStream["w1:p2"'))).toEqual([]);
  // The scrollback transcript (a 0.49 host) reads it itself: 400 lines once, then 100-line deltas at 1 Hz.
  const scroll = lines().filter((c) => c.startsWith('paneRead["w1:p2",') && !c.endsWith(",true]"));
  expect(scroll.length).toBeGreaterThan(0);
  expect(scroll.length).toBeLessThanOrEqual(4);
  expect(scroll.every((c) => /^paneRead\["w1:p2",(400|100)(,null)?\]$/.test(c))).toBe(true);
  await app.press("id:tab-terminal");
  await app.waitFor("id:workspace-terminal");
  await app.waitUntil(() => lines().some((c) => c.startsWith('paneStream["w1:p2"')));
});

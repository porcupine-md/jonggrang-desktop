// The v4 agent model: status priority, attention items, the incremental
// transcript, needs-input detection (debounced, self-clearing), the prompt
// queue, notifications / badge hooks and the v4 actions, over MockBackend.v4().
import { expect, test } from "nsh/test";
import {
  agentStatesOf,
  attentionItemsOf,
  createStore,
  MockBackend,
  nativeParsers,
  paneOfAgent,
  TranscriptCache,
  V4_AGENTS,
  V4_SCREENS,
  type AgentNotice,
  type AgentView,
  type Pane,
  type TranscriptItem,
} from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function v4(extra: { workingWindowMs?: number; quietMs?: number } = {}) {
  const mock = MockBackend.v4();
  const notices: AgentNotice[] = [];
  const badges: number[] = [];
  const store = createStore(mock, {
    ...FAST,
    model: {
      quietMs: extra.quietMs ?? 30,
      tickMs: 20,
      recheckMs: 60,
      workingWindowMs: extra.workingWindowMs ?? 300,
      notify: (n) => notices.push(n),
      setBadge: (n) => badges.push(n),
    },
  });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.panes().length === 9);
  // The snapshot parses every agent pane once: worker-2's question shows up.
  await until(() => store.agentView("worker-2")?.needsInput != null);
  await until(() => store.reviewQueue() !== null && store.confirms().length === 1);
  return { mock, store, notices, badges };
}

const statesOf = (views: AgentView[]) => Object.fromEntries(views.map((v) => [v.name, v.state]));

// ---------------------------------------------------------------- pure

test("status priority: needs-you > failed > blocked > working > idle > done", () => {
  const now = 10_000;
  const pane = (state: string, kind?: string): Pane => ({ id: "p", focused: false, program_status: { state, seen: true, source: "agent", kind } });
  const needs = { kind: "permission" as const, title: "Bash command", question: "Do you want to proceed?", options: [], raw_box: "" };
  expect(agentStatesOf({ now, needsInput: needs, task: { id: "t", title: "t", status: "review" }, pane: pane("working") })).toEqual(["needs-you", "failed", "working"]);
  expect(agentStatesOf({ now, task: { id: "t", title: "t", status: "review" }, pane: pane("working") })).toEqual(["failed", "working"]);
  // Recent output is a working hint only for a harness other than Claude Code and a pane without program_status.
  expect(agentStatesOf({ now, harness: "pi", task: { id: "t", title: "t", status: "waiting" }, lastOutputAt: now - 1000 })).toEqual(["blocked", "working"]);
  // Output older than the window is not working.
  expect(agentStatesOf({ now, harness: "pi", agentStatus: "idle", lastOutputAt: now - 6000 })).toEqual(["idle"]);
  expect(agentStatesOf({ now, harness: "pi", agentStatus: "idle", lastOutputAt: now - 6000, workingWindowMs: 7000 })).toEqual(["working"]);
  // Claude Code repaints its spinner / status line while idle: its output never means working.
  expect(agentStatesOf({ now, harness: "claude", agentStatus: "idle", lastOutputAt: now - 100 })).toEqual(["idle"]);
  expect(agentStatesOf({ now, agentStatus: "idle", lastOutputAt: now - 100 })).toEqual(["idle"]);
  // A program_status says more than output, whatever the harness.
  expect(agentStatesOf({ now, harness: "pi", pane: pane("idle"), lastOutputAt: now - 100 })).toEqual(["idle"]);
  expect(agentStatesOf({ now, task: { id: "t", title: "t", status: "done" } })).toEqual(["done"]);
  expect(agentStatesOf({ now, agentStatus: "stopped" })).toEqual(["done"]);
  // program_status blocked on a permission is needs-you; an error exit is failed.
  expect(agentStatesOf({ now, pane: pane("blocked", "permission") })[0]).toBe("needs-you");
  expect(agentStatesOf({ now, pane: pane("error") })[0]).toBe("failed");
  expect(agentStatesOf({ now, reviewForUser: true, task: { id: "t", title: "t", status: "approval" } })).toEqual(["needs-you", "done"]);
});

test("attention items come in §3.5 section order and keep their first-seen age", () => {
  const view = (name: string, state: AgentView["state"], extra: Partial<AgentView> = {}): AgentView => ({
    id: name, name, role: "worker", harness: "claude", pane: `p-${name}`, task: null, state, states: [state],
    needsInput: null, confirm: null, unseen: false, lastOutputAt: null, activity: null, ...extra,
  });
  const items = attentionItemsOf({
    views: [
      view("done-1", "done", { unseen: true }),
      view("ask", "needs-you", { needsInput: { kind: "question", title: "q", question: "Which?", options: [], raw_box: "" } }),
    ],
    tasks: [{ id: "t9", title: "Broken", status: "review", assignee: "x" }],
    reviewQueue: { approvals: [{ task: "t8", title: "Ready", assignee: "y", lanes: [{ lane: "product", approved: false }] }], reviewers: [] },
    confirms: [{ id: "c", tool: "pane_keys", why: null, pane: "p-ask", client: null, until: null }],
    leaseRequests: [{ id: "l1", from: "z", glob: "src/**" }],
    firstSeen: { "question:ask": 5 },
    now: 100,
  });
  expect(items.map((x) => x.id)).toEqual(["question:ask", "confirm:c", "lease:l1", "review:t8", "failed:t9", "done:done-1"]);
  expect(items.map((x) => x.section)).toEqual(["needs-you", "needs-you", "needs-you", "reviews", "failed", "done"]);
  expect(items[0].since).toBe(5);
  expect(items[1].since).toBe(100);
  expect(items[1].agent).toBe("ask");
  expect(items[0].verb).toBe("asks you");
  expect(items[4].verb).toBe("gate failed");
});

test("the bridge parsers find each prompt kind on the fixture screens", () => {
  const perm = nativeParsers.detectNeedsInput(V4_SCREENS.permission, "claude");
  expect(perm?.kind).toBe("permission");
  expect(perm?.command).toBe("rm -rf target/ node_modules/.cache");
  expect(perm?.options.map((o) => o.key)).toEqual(["1", "2", "3"]);
  expect(nativeParsers.detectNeedsInput(V4_SCREENS.question, "claude")?.kind).toBe("question");
  expect(nativeParsers.detectNeedsInput(V4_SCREENS.yesNo, "pi")?.kind).toBe("yes_no");
  expect(nativeParsers.detectNeedsInput(V4_SCREENS.working, "claude")).toBe(null);
  const items = nativeParsers.parseTranscript(V4_SCREENS.working, "claude");
  expect(items.some((i) => i.type === "tool" && i.name === "Update")).toBe(true);
});

test("the transcript cache parses only the new tail, follows a sliding window and restarts on a clear", () => {
  const seen: string[] = [];
  const cache = new TranscriptCache((t) => {
    seen.push(t);
    return t
      .split("\n")
      .filter((l) => l.startsWith("● "))
      .map((l): TranscriptItem => ({ type: "assistant", text: l.slice(2) }));
  });
  const a = "● one\n  more\n● two\n";
  expect(cache.update(a).map((x) => (x as { text: string }).text)).toEqual(["one", "two"]);
  expect(cache.update(a)).toBe(cache.update(a)); // unchanged text: no work, same array
  const parses = cache.parses;
  const b = a + "  two more\n● three\n";
  expect(cache.update(b).map((x) => (x as { text: string }).text)).toEqual(["one", "two", "three"]);
  // Only the tail since the last block start was parsed, never `● one` again.
  expect(seen.slice(-2).some((t) => t.includes("● one"))).toBe(false);
  expect(cache.parses - parses).toBe(2);
  // A sliding window (pane_read's last N lines) still appends.
  const slid = b.split("\n").slice(2).join("\n") + "● four\n";
  expect(cache.update(slid).map((x) => (x as { text: string }).text)).toEqual(["one", "two", "three", "four"]);
  // A cleared pane starts over.
  expect(cache.update("● fresh\n").map((x) => (x as { text: string }).text)).toEqual(["fresh"]);
});

// ---------------------------------------------------------------- over the store

test("every fixture agent shows its §2 state; the inbox has every section", async () => {
  const { store, mock } = await v4();
  expect(statesOf(store.agentViews())).toEqual({ ...V4_AGENTS });
  const w1 = store.agentView("worker-1")!;
  expect(w1.needsInput?.kind).toBe("permission");
  expect(w1.confirm?.id).toBe("c1");
  expect(w1.activity).toBe("wants to run rm -rf target/ node_modules/.cache");
  expect(store.agentView("worker-4")?.task?.id).toBe("billing");
  expect(store.agentView("worker-4")?.harness).toBe("pi");
  const kinds = store.attention().map((x) => `${x.section}/${x.kind}/${x.agent}`);
  expect(kinds).toEqual([
    "needs-you/permission/worker-1",
    "needs-you/question/worker-2",
    "needs-you/confirm/worker-1",
    "reviews/review/worker-7",
    "failed/failed/worker-4",
    "done/done/worker-6",
  ]);
  expect(store.attentionCount()).toBe(5);
  expect(store.attentionCounts()).toEqual({ needsYou: 3, reviews: 1, failed: 1, done: 1, all: 5 });
  expect(store.attentionIn("reviews")[0].lanes).toEqual(["product"]);
  // The screen was read with screen=true, not on every frame.
  expect(mock.callsOf("paneRead").filter((c) => c[2] === true).length).toBeGreaterThan(0);
  // The failed item's log comes from gate_log.
  const log = await store.gateLog("billing");
  expect(log.text).toContain("gate failed: exit 1");
  store.stop();
});

test("a prompt clears itself once it leaves the screen; approve sends the exact key", async () => {
  const { store, mock } = await v4();
  await store.approve("worker-1", "2");
  expect(mock.callsOf("paneKeys").at(-1)).toEqual(["w1:p2", ["2"]]);
  // The answer in the terminal: the box goes away, output follows.
  mock.setPaneText("w1:p2", V4_SCREENS.working);
  mock.appendPane("w1:p2", "● Cleared.\n");
  await until(() => store.agentView("worker-1")?.needsInput === null);
  expect(store.attention().some((x) => x.id === "permission:worker-1")).toBe(false);
  // worker-2 answers in its own terminal (no event at all): the re-check clears it.
  mock.setPaneText("w1:p3", V4_SCREENS.idle);
  await until(() => store.agentView("worker-2")?.needsInput === null);
  store.stop();
});

test("output is debounced: a burst reads the screen once; a status-line repaint never makes an idle agent working", async () => {
  const { store, mock } = await v4({ workingWindowMs: 250, quietMs: 60 });
  const screenReads = () => mock.callsOf("paneRead").filter((c) => c[0] === "w1:p1" && c[2] === true).length;
  await sleep(80);
  const before = screenReads();
  for (let i = 0; i < 5; i++) mock.appendPane("w1:p1", `line ${i}\n`);
  await until(() => screenReads() === before + 1);
  await sleep(150);
  expect(screenReads()).toBe(before + 1);
  // The lead's program_status is idle: the repaint is not work, so a message goes out at once.
  expect(store.agentView("lead")?.state).toBe("idle");
  expect(store.agentView("lead")?.busy).toBe(false);
  expect(await store.prompt("lead", "hello")).toBe("sent");
  expect(mock.callsOf("agentPrompt").map((c) => c.slice(0, 2))).toEqual([["lead", "hello"]]);
  store.stop();
});

test("prompt queue never holds a message forever: it sends once the agent is not clearly busy; a failure stays on the chip", async () => {
  const { store, mock } = await v4();
  // worker-5 is blocked (task waiting), not busy: a queued message goes out on the next tick.
  store.queuePrompt("worker-5", "are you stuck?");
  await until(() => mock.callsOf("agentPrompt").some((c) => c[0] === "worker-5"));
  await until(() => store.queue()["worker-5"] === undefined);
  // A failed send keeps the text and says why; it is not retried at once and never toasts.
  mock.failures.agentPrompt = "project_ambiguous: several projects in scope";
  store.queuePrompt("worker-6", "hello?");
  await until(() => !!store.queue()["worker-6"]?.error);
  expect(store.queue()["worker-6"].text).toBe("hello?");
  expect(store.queue()["worker-6"].error).toContain("project_ambiguous");
  const tries = mock.callsOf("agentPrompt").filter((c) => c[0] === "worker-6").length;
  await sleep(300);
  expect(mock.callsOf("agentPrompt").filter((c) => c[0] === "worker-6").length).toBe(tries);
  // Sent directly to an idle agent, a failure rejects (the composer shows it and keeps the text).
  let err = "";
  await store.prompt("lead", "hi").catch((e) => (err = String(e)));
  expect(err).toContain("project_ambiguous");
  expect(store.queue()["lead"]).toBe(undefined);
  delete mock.failures.agentPrompt;
  store.stop();
});

test("prompt queue: a busy agent gets one chip, edits replace it, and it sends on idle", async () => {
  const { store, mock } = await v4();
  expect(await store.prompt("worker-3", "add a test")).toBe("queued");
  expect(await store.prompt("worker-3", "add two tests")).toBe("queued");
  expect(Object.keys(store.queue())).toEqual(["worker-3"]);
  expect(store.queue()["worker-3"].text).toBe("add two tests");
  expect(store.queue()["worker-3"].volatile).toBe(true);
  store.editQueued("worker-3", "add three tests");
  expect(mock.callsOf("agentPrompt")).toHaveLength(0);
  // worker-3 finishes its turn.
  mock.emit({ type: "pane_change", what: "program_status_changed", pane: "w1:p4", raw: { program_status: { state: "idle", seen: true, source: "agent" } } });
  await until(() => mock.callsOf("agentPrompt").length === 1);
  expect(mock.callsOf("agentPrompt")[0].slice(0, 2)).toEqual(["worker-3", "add three tests"]);
  await until(() => store.queue()["worker-3"] === undefined);
  // An idle agent gets the prompt at once; remove and send-now work on a chip.
  expect(await store.prompt("lead", "plan search")).toBe("sent");
  store.queuePrompt("worker-5", "later");
  store.removeQueued("worker-5");
  expect(store.queue()["worker-5"]).toBe(undefined);
  store.queuePrompt("worker-6", "now please");
  await store.sendQueuedNow("worker-6");
  expect(mock.callsOf("agentPrompt").some((c) => c[0] === "worker-6" && c[1] === "now please")).toBe(true);
  store.stop();
});

test("prompt queue: an agent showing a permission box gets the prompt queued, never typed into the box", async () => {
  const { store, mock } = await v4();
  await until(() => store.agentView("worker-1")?.needsInput?.kind === "permission");
  const before = { prompt: mock.callsOf("agentPrompt").length, send: mock.callsOf("paneSend").length, keys: mock.callsOf("paneKeys").length };
  expect(await store.prompt("worker-1", "1")).toBe("queued");
  expect(store.queue()["worker-1"].text).toBe("1");
  // Send now is held too while the box is up.
  await store.sendQueuedNow("worker-1");
  await sleep(100);
  expect(mock.callsOf("agentPrompt")).toHaveLength(before.prompt);
  expect(mock.callsOf("paneSend")).toHaveLength(before.send);
  expect(mock.callsOf("paneKeys")).toHaveLength(before.keys);
  expect(store.queue()["worker-1"]?.text).toBe("1");
  store.stop();
});

test("notifications for needs-you / failed / review-ready unless that agent is focused; badge follows the count", async () => {
  const { store, mock, notices, badges } = await v4();
  await until(() => badges.length > 0);
  expect(badges.at(-1)).toBe(5);
  store.setFocusedAgent("worker-5");
  // worker-5 gets a prompt while focused: no notification.
  mock.setPaneText("w1:p6", V4_SCREENS.permission);
  await store.checkNeedsInput("w1:p6");
  await until(() => store.agentView("worker-5")?.state === "needs-you");
  store.evaluateAttention();
  expect(notices.some((n) => n.agent === "worker-5")).toBe(false);
  // worker-3 fails its gate while nobody looks at it.
  mock.setTaskStatus("api-routes", "review");
  await until(() => store.agentView("worker-3")?.state === "failed");
  await until(() => notices.some((n) => n.agent === "worker-3" && n.kind === "failed"));
  // A new task waits for the user's review.
  mock.data.reviewQueue!.approvals.push({ task: "search", title: "Search", assignee: "lead", lanes: [{ lane: "product", approved: false }] });
  await store.refreshReviewQueue();
  await until(() => notices.some((n) => n.kind === "review" && n.id === "review:search"));
  await until(() => badges.at(-1) === 8);
  store.stop();
});

test("actions: stop is Escape, typeToPane sends text, new task prompts the lead", async () => {
  const { store, mock } = await v4();
  await store.stopAgent("worker-3");
  expect(mock.callsOf("paneKeys").at(-1)).toEqual(["w1:p4", ["Escape"]]);
  await store.typeToPane("worker-2", "mock the API");
  expect(mock.callsOf("paneSend").at(-1)).toEqual(["w1:p3", "mock the API", true]);
  await store.newTask("Add CSV export");
  expect(mock.callsOf("agentPrompt").at(-1)?.slice(0, 2)).toEqual(["lead", "Add CSV export"]);
  expect(store.leadAgent()?.name).toBe("lead");
  await store.taskRetry("billing");
  expect(mock.callsOf("taskRetry").at(-1)).toEqual(["billing"]);
  await store.reviewReject("api-auth", "copy is wrong");
  expect(mock.callsOf("reviewReject").at(-1)).toEqual(["api-auth", "copy is wrong"]);
  store.stop();
});

test("transcript: parsed from the watched scrollback, updated as it grows", async () => {
  const { store, mock } = await v4();
  const stop = store.watchTranscript("worker-3");
  await until(() => store.transcript("worker-3").length > 0);
  expect(store.transcript("worker-3").some((i) => i.type === "tool" && i.name === "Update")).toBe(true);
  mock.appendPane("w1:p4", "\n● Bash(npm test)\n  ⎿  Error: Exit code 1\n");
  await until(() => store.transcript("worker-3").some((i) => i.type === "tool" && i.name === "Bash"));
  const bash = store.transcript("worker-3").find((i) => i.type === "tool" && i.name === "Bash") as Extract<TranscriptItem, { type: "tool" }>;
  expect(bash.exit_code).toBe(1);
  stop();
  store.disconnect();
  expect(store.transcript("worker-3")).toEqual([]);
  store.stop();
});

test("paneOfAgent: with the open project's root, another project's pane of the same name never matches", () => {
  const mine = { id: "w1:p1", focused: false, kind: "agent", agent: { name: "lead", project: "/home/u/jg-uji" } } as Pane;
  const theirs = { id: "w2:p1", focused: false, kind: "agent", agent: { name: "lead", project: "/home/u/jonggrang2" } } as Pane;
  expect(paneOfAgent({ name: "lead" }, [theirs, mine], "/home/u/jg-uji")).toBe(mine);
  expect(paneOfAgent({ name: "lead" }, [theirs], "/home/u/jg-uji/")).toBe(null);
  // Pane ids repeat across candi sessions: the agent's own `pane` id on another project's pane is not its pane.
  expect(paneOfAgent({ name: "lead", pane: "w2:p1" }, [theirs], "/home/u/jg-uji")).toBe(null);
  expect(paneOfAgent({ name: "lead", pane: "w1:p1" }, [theirs, mine], "/home/u/jg-uji")).toBe(mine);
  // No root known (or a bare name, as mocks give): the name alone still matches.
  expect(paneOfAgent({ name: "lead" }, [theirs], null)).toBe(theirs);
  expect(paneOfAgent({ name: "lead" }, [theirs], "jg-uji")).toBe(theirs);
  // A pane without a project is not ruled out.
  const bare = { id: "w3:p1", focused: false, agent: { name: "lead" } } as Pane;
  expect(paneOfAgent({ name: "lead" }, [bare], "/home/u/jg-uji")).toBe(bare);
});

// ---------------------------------------------------------------- 0.50 host

async function v50() {
  const mock = MockBackend.v50();
  const store = createStore(mock, { ...FAST, model: { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, notify: () => undefined, setBadge: () => undefined } });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.agentFeatures() !== null);
  return { mock, store };
}

test("0.50: features are read once per connection; state and needs_input come from the host", async () => {
  const { store, mock } = await v50();
  expect(store.agentFeatures()).toEqual({ transcript: true, agent_state: true, prompt_queue: true, interrupt: true, harness_status: true });
  await until(() => store.harnesses() !== null && store.hostInfo() !== null);
  expect(store.harnesses()?.map((h) => h.harness)).toEqual(["claude", "codex", "pi"]);
  expect(store.hostInfo()?.path).toBe("/usr/local/bin/jonggrang");
  const w1 = store.agentView("worker-1")!;
  expect(w1.state).toBe("needs-you");
  expect(w1.needsInput?.kind).toBe("permission");
  expect(w1.needsInput?.options.map((o) => o.key)).toEqual(["1", "2", "3"]);
  expect(store.agentView("worker-2")?.needsInput?.kind).toBe("question");
  const w3 = store.agentView("worker-3")!;
  expect(w3.state).toBe("working");
  expect(w3.busy).toBe(true);
  expect([w3.contextTokens, w3.contextBudget]).toEqual([84000, 200000]);
  // agent.state patches the board: no team_status re-fetch.
  const fetches = mock.callsOf("teamStatus").length;
  mock.setAgentState("worker-3", "needs_input", { text: "Allow Bash(npm test)?", answer_keys: ["y", "n"] });
  await until(() => store.agentView("worker-3")?.needsInput?.kind === "yes_no");
  expect(store.agentView("worker-3")?.needsInput?.options.map((o) => o.label)).toEqual(["Yes", "No"]);
  mock.setAgentState("worker-3", "idle");
  await until(() => store.agentView("worker-3")?.state === "idle");
  expect(store.agentView("worker-3")?.needsInput).toBe(null);
  await sleep(50);
  expect(mock.callsOf("teamStatus").length).toBe(fetches);
  expect(mock.callsOf("agentFeatures").length).toBe(1);
  store.stop();
});

test("0.50: the transcript comes from agent_transcript and follows agent.transcript events", async () => {
  const { store, mock } = await v50();
  const stop = store.watchTranscript("worker-3");
  await until(() => store.transcript("worker-3").length === 3);
  const items = store.transcript("worker-3");
  expect(items[0]).toEqual({ type: "user", text: "You are worker-3. Call task_next and do the task." });
  const edit = items[2] as Extract<TranscriptItem, { type: "tool" }>;
  expect([edit.name, edit.target, edit.ok, edit.output]).toEqual(["Edit", "src/api/routes.ts", true, ["Updated src/api/routes.ts with 12 additions"]]);
  mock.appendTranscript("worker-3", { id: "e5", kind: "tool_use", text: "", name: "Bash", input_summary: "npm test" }, { id: "e6", kind: "tool_result", text: "", ok: false, summary: "Error: Exit code 1" });
  await until(() => store.transcript("worker-3").length === 4);
  expect(mock.callsOf("agentTranscript").at(-1)).toEqual(["a4", "4", undefined]);
  expect((store.transcript("worker-3")[3] as Extract<TranscriptItem, { type: "tool" }>).ok).toBe(false);
  expect(mock.callsOf("paneRead").filter((a) => a[2] !== true).length).toBe(0);
  stop();
  // pi keeps no log the host reads: the pane's scrollback is parsed instead.
  const stopPi = store.watchTranscript("worker-4");
  await until(() => mock.callsOf("paneRead").some((a) => a[0] === "w1:p5" && a[2] !== true));
  stopPi();
  store.stop();
});

test("0.50: the queue chip is the host's queue: edit = cancel + queue, Send now = send_now, remove = cancel", async () => {
  const { store, mock } = await v50();
  expect(await store.prompt("worker-3", "also add tests")).toBe("queued");
  expect(store.queue()["worker-3"]).toMatchObject({ text: "also add tests", volatile: false, hostId: 1, position: 1 });
  await store.editQueued("worker-3", "also add e2e tests");
  expect(mock.callsOf("agentPromptCancel").at(-1)).toEqual([1]);
  expect(mock.callsOf("agentPrompt").at(-1)).toEqual(["worker-3", "also add e2e tests", undefined, { queue: true }]);
  await until(() => store.queue()["worker-3"]?.hostId === 2);
  await store.sendQueuedNow("worker-3");
  expect(mock.callsOf("agentPromptSendNow").at(-1)).toEqual([2, undefined]);
  await until(() => !store.queue()["worker-3"]);
  // The host delivers on its own; the app never auto-sends a host-held prompt.
  expect(await store.prompt("worker-3", "then docs")).toBe("queued");
  const sent = mock.callsOf("agentPrompt").length;
  await sleep(80);
  expect(mock.callsOf("agentPrompt").length).toBe(sent);
  mock.deliverNext("worker-3");
  await until(() => !store.queue()["worker-3"]);
  expect(await store.prompt("worker-3", "one more")).toBe("queued");
  await store.removeQueued("worker-3");
  // A refresh already in flight may show it once more; the cancel's agent.prompt settles it.
  await until(() => store.queue()["worker-3"] === undefined);
  expect(mock.hostQueue.filter((p) => p.status === "queued").length).toBe(0);
  // An idle agent gets it at once.
  expect(await store.prompt("lead", "plan the release")).toBe("sent");
  store.stop();
});

test("0.50: Stop is agent_interrupt; answers go through pane_keys / agent_prompt answer and clear the card", async () => {
  const { store, mock } = await v50();
  await store.stopAgent("worker-3");
  expect(mock.callsOf("agentInterrupt").at(-1)).toEqual(["worker-3", "w1:p4"]);
  expect(mock.callsOf("paneKeys").some((a) => (a[1] as string[])[0] === "Escape")).toBe(false);
  await store.approve("worker-1", "1");
  expect(mock.callsOf("paneKeys").at(-1)).toEqual(["w1:p2", ["1"]]);
  expect(store.agentView("worker-1")?.needsInput).toBe(null);
  await store.answer("worker-2", "Postgres");
  expect(mock.callsOf("agentPrompt").at(-1)).toEqual(["worker-2", "Postgres", undefined, { answer: true }]);
  expect(store.agentView("worker-2")?.needsInput).toBe(null);
  // A new question after the answer shows again.
  mock.setAgentState("worker-2", "needs_input", { text: "And the ORM?", answer_keys: [] });
  await until(() => store.agentView("worker-2")?.needsInput?.question === "And the ORM?");
  store.stop();
});

test("0.49 host: no 0.50 calls; the app queue, pane parsing and Escape stay", async () => {
  const { store, mock } = await v4();
  await until(() => store.agentFeatures() !== null);
  expect(store.agentFeatures()?.transcript).toBe(false);
  expect(store.harnesses()).toBe(null);
  expect(store.agentView("worker-3")?.contextTokens).toBe(null);
  expect(await store.prompt("worker-3", "later")).toBe("queued");
  expect(store.queue()["worker-3"]?.volatile).toBe(true);
  await store.stopAgent("worker-3");
  expect(mock.callsOf("paneKeys").at(-1)).toEqual(["w1:p4", ["Escape"]]);
  for (const m of ["agentTranscript", "agentPromptList", "agentInterrupt", "harnessStatus"]) expect(mock.callsOf(m).length).toBe(0);
  store.stop();
});

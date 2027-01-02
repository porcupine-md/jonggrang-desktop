// The v4 agent model: status priority, attention items, the incremental
// transcript, needs-input detection (debounced, self-clearing), the prompt
// queue, notifications / badge hooks and the v4 actions, over MockBackend.v4().
import { expect, test } from "nsh/test";
import {
  activityOf,
  agentStatesOf,
  countDiffFiles,
  lastToolLine,
  ledgerSeconds,
  pendingDep,
  toolVerb,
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
import {
  attentionCountOf as countOf,
  isPlainQuestion,
  isScreenBox,
  trustKeys,
  isTrustPrompt,
  localCommandOf,
  needsInputOfHost,
  pendingToolTarget,
  QUESTION_HOLD_MS,
  questionChoices,
  mergeScrollback,
  structuredPromptOf,
  transcriptItemsOf,
} from "./agentModel";
import { answerButtons, trustBannerText } from "../screens/agent/ApprovalCard";
import { roleTask } from "../shell/status";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function v4(extra: { workingWindowMs?: number; quietMs?: number; scrollbackPollMs?: number } = {}) {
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
      scrollbackPollMs: extra.scrollbackPollMs,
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
  expect(w1.activity).toBe("Wants to run rm -rf target/ node_modules/.cache");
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

async function v50(model: { quietMs?: number; recheckMs?: number } = {}) {
  const mock = MockBackend.v50();
  const store = createStore(mock, { ...FAST, model: { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, notify: () => undefined, setBadge: () => undefined, ...model } });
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
  expect(mock.callsOf("agentTranscript").filter((c) => c[0] === "a4").at(-1)).toEqual(["a4", "4", undefined]);
  expect((store.transcript("worker-3")[3] as Extract<TranscriptItem, { type: "tool" }>).ok).toBe(false);
  expect(mock.callsOf("paneRead").filter((a) => a[2] !== true).length).toBe(0);
  stop();
  // pi keeps no log the host reads: the pane's scrollback is parsed instead.
  const stopPi = store.watchTranscript("worker-4");
  await until(() => mock.callsOf("paneRead").some((a) => a[0] === "w1:p5" && a[2] !== true));
  stopPi();
  store.stop();
});

test("send-scroll-jump: a host transcript reset keeps the old items shown until the refetch is in", async () => {
  const { store, mock } = await v50();
  const stop = store.watchTranscript("worker-3");
  await until(() => store.transcript("worker-3").length === 3);
  // What the Conversation shows each time the model asks the host for the transcript again.
  const lengths: number[] = [];
  const fetchTx = mock.agentTranscript.bind(mock);
  mock.agentTranscript = ((...a: Parameters<typeof fetchTx>) => (lengths.push(store.transcript("worker-3").length), fetchTx(...a))) as typeof fetchTx;
  mock.transcripts["worker-3"].push({ id: "e5", kind: "assistant", text: "after the reset" });
  const list = mock.transcripts["worker-3"];
  mock.emit({ type: "agent_transcript", agent: "a4", project: mock.data.board.project ?? null, harness: "claude", cursor: String(list.length), from: "0", reset: true } as never);
  await until(() => store.transcript("worker-3").length === 4);
  expect(lengths.includes(0)).toBe(false);
  expect((store.transcript("worker-3")[3] as { text: string }).text).toBe("after the reset");
  expect(lengths.length).toBeGreaterThan(0);
  stop();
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

test("Stop: 'Stopping…' until the screen shows the interrupt, then idle although the host still says working; cleared by the next host state", async () => {
  const { store, mock } = await v50();
  expect(store.agentView("worker-3")?.busy).toBe(true);
  mock.setPaneText("w1:p4", "⏺ Bash(ls)\n✻ Working… (12s · esc to interrupt)\n❯ ");
  await store.stopAgent("worker-3");
  expect(mock.callsOf("agentInterrupt").at(-1)).toEqual(["worker-3", "w1:p4"]);
  // Optimistic at once, the spinner still up: Stopping…, still busy.
  expect(store.agentView("worker-3")?.stopping).toBe(true);
  await sleep(120);
  expect(store.agentView("worker-3")?.stopping).toBe(true);
  expect(store.agentView("worker-3")?.busy).toBe(true);
  // The pane shows the interrupt; the host keeps `working`.
  mock.setPaneText("w1:p4", "⏺ Bash(ls)\n  ⎿  Interrupted · What should Claude do instead?\n❯ ");
  await until(() => store.agentView("worker-3")?.busy === false);
  const v = store.agentView("worker-3")!;
  expect([v.state, v.stopping, v.hostState]).toEqual(["idle", false, "idle"]);
  expect((mock.data.board.agents.find((a) => a.name === "worker-3") as { state?: string } | undefined)?.state).toBe("working");
  // The host's next state (a new turn) clears the override.
  await sleep(1100);
  mock.setAgentState("worker-3", "working");
  await until(() => store.agentView("worker-3")?.busy === true);
  expect(store.agentView("worker-3")?.state).toBe("working");
  store.stop();
});

test("Stop: the transcript's interrupt mark, or Claude Code's prompt back without a spinner, also ends Stopping; no sign gives up", async () => {
  const { store, mock } = await v50();
  // The transcript (watched: the Conversation is open).
  const unwatch = store.watchTranscript("worker-3");
  await sleep(80);
  mock.setPaneText("w1:p4", "✻ Working… (3s · esc to interrupt)");
  await store.stopAgent("worker-3");
  mock.appendTranscript("worker-3", { id: "int1", kind: "user", text: "[Request interrupted by user]" } as never);
  await until(() => store.agentView("worker-3")?.busy === false);
  unwatch();
  store.stop();

  // The input prompt without a spinner on two reads in a row.
  const b = await v50();
  b.mock.setPaneText("w1:p4", "✻ Working… (3s · esc to interrupt)");
  await b.store.stopAgent("worker-3");
  await sleep(80);
  expect(b.store.agentView("worker-3")?.stopping).toBe(true);
  b.mock.setPaneText("w1:p4", "╭──╮\n│ ❯ │\n╰──╯");
  await until(() => b.store.agentView("worker-3")?.busy === false);
  b.store.stop();

  // Nothing shows: Stopping gives up, the Stop button comes back.
  const mock2 = MockBackend.v50();
  const store2 = createStore(mock2, { ...FAST, model: { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, stopGiveUpMs: 200, notify: () => undefined, setBadge: () => undefined } });
  store2.start();
  await until(() => store2.machines().length === 1);
  await store2.connect("devbox", "app");
  await until(() => store2.online() && store2.agentFeatures() !== null && !!store2.agentView("worker-3")?.busy);
  mock2.setPaneText("w1:p4", "✻ Working… (3s · esc to interrupt)");
  await store2.stopAgent("worker-3");
  expect(store2.agentView("worker-3")?.stopping).toBe(true);
  await until(() => store2.agentView("worker-3")?.stopping === false);
  expect(store2.agentView("worker-3")?.busy).toBe(true);
  store2.stop();
});

test("Stop: a refused interrupt drops Stopping; an idle agent gets no mark", async () => {
  const { store, mock } = await v50();
  expect(store.agentView("lead")?.busy).toBe(false);
  await store.stopAgent("lead");
  expect(store.agentView("lead")?.stopping).toBe(false);
  mock.failures.agentInterrupt = "denied: read-only device";
  await expect(store.stopAgent("worker-3")).rejects.toThrow("denied");
  expect(store.agentView("worker-3")?.stopping).toBe(false);
  expect(store.agentView("worker-3")?.busy).toBe(true);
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

// ---------------------------------------------------------------- sidebar activity line (§12)

test("activity line: needs you, failed gate, waiting on a dep, last tool while working, else the program's message", () => {
  const view = (extra: Partial<AgentView>): Omit<AgentView, "activity"> => ({
    id: "a2", name: "worker-1", role: "worker", harness: "claude", pane: "p", task: null, state: "working", states: ["working"],
    needsInput: null, confirm: null, unseen: false, lastOutputAt: null, busy: true, ...extra,
  });
  const pane = { id: "p", focused: false, program_status: { state: "working", seen: true, source: "agent", msg: "Working" } } as Pane;
  expect(toolVerb("mcp__jonggrang__link_send")).toBe("link_send");
  expect(toolVerb("mcp__my_srv__task_next")).toBe("task_next");
  expect(toolVerb("Bash")).toBe("Bash");
  expect(lastToolLine([
    { type: "tool", name: "Edit", target: "src/login/Form.tsx", output: [], added: 9, removed: 1 },
    { type: "assistant", text: "done" },
  ])).toBe("Edit src/login/Form.tsx +9 −1");
  expect(lastToolLine([{ type: "tool", name: "Bash", target: "cargo  test\n-p gateway", output: [] }])).toBe("Bash cargo test -p gateway");
  expect(lastToolLine([{ type: "user", text: "hi" }])).toBe(null);
  const tasks = [
    { id: "api", title: "API", status: "done" as const },
    { id: "login-form", title: "Login", status: "running" as const },
    { id: "ui", title: "UI", status: "waiting" as const, deps: ["api", "login-form"] },
  ];
  expect(pendingDep(tasks[2], tasks)).toBe("login-form");
  expect(activityOf(view({}), pane, "Bash npm test")).toBe("Bash npm test");
  expect(activityOf(view({}), pane, null)).toBe("Working");
  // An idle agent's old tool call is not news: the row's own fallback says it.
  expect(activityOf(view({ state: "idle", states: ["idle"], busy: false }), null, "Edit x")).toBe(null);
  expect(activityOf(view({ state: "blocked", states: ["blocked"], task: tasks[2] }), pane, "Edit x", tasks)).toBe("Waiting on login-form");
  expect(activityOf(view({ state: "failed", states: ["failed"], task: { id: "t9", title: "t", status: "review" } }), pane, "Edit x")).toBe("Gate failed · t9");
  const perm = { kind: "permission" as const, title: "Bash", question: "?", command: "rm -rf target/", options: [], raw_box: "" };
  expect(activityOf(view({ state: "needs-you", needsInput: perm }), pane, "Edit x")).toBe("Wants to run rm -rf target/");
  // The host's placeholder is never the sidebar's command.
  const reading = needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1", "2", "3"] });
  expect(activityOf(view({ state: "needs-you", needsInput: reading }), pane)).toBe("Reading prompt…");
  expect(activityOf(view({ state: "needs-you", needsInput: { ...perm, command: null } }), pane)).toBe("Reading prompt…");
  // An MCP tool: the named sentence.
  const mcp = { ...perm, command: "jonggrang · link_send", reason: "to: lead\nmessage: hi" };
  expect(activityOf(view({ state: "needs-you", needsInput: mcp }), pane)).toBe("Wants to message lead");
});

test("host-path MCP prompts: the pending mcp__ tool names the command, its input_summary the reason", () => {
  const view = (extra: Partial<AgentView>): Omit<AgentView, "activity"> => ({
    id: "a2", name: "worker-1", role: "worker", harness: "claude", pane: "p", task: null, state: "needs-you", states: ["needs-you"],
    needsInput: null, confirm: null, unseen: false, lastOutputAt: null, busy: false, ...extra,
  });
  const n = needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1", "2", "3"] }, null, 'title: "Create tally.py"', "mcp__jonggrang__task_add");
  expect([n.kind, n.command, n.reason]).toEqual(["permission", "jonggrang · task_add", 'title: "Create tally.py"']);
  expect(activityOf(view({ state: "needs-you", needsInput: n }), null)).toBe("Wants to add task “Create tally.py”");
  // The host's own tool field works too; a non-MCP pending tool keeps its target as the command.
  expect(needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1", "2"], tool: "mcp__github__create_issue" }).command).toBe("github · create_issue");
  const bash = needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1", "2"] }, null, "npm test", "Bash");
  expect([bash.command, bash.reason]).toEqual(["npm test", null]);
  // The screen's parsed command still wins.
  const parsed = { kind: "permission" as const, title: "Tool use", question: "?", command: "jonggrang · link_send", reason: "to: lead", options: [{ key: "1", label: "Yes" }], raw_box: "" };
  expect(needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1"] }, parsed, "x", "mcp__jonggrang__task_add")).toMatchObject({ command: "jonggrang · link_send", reason: "to: lead" });
});

test("0.50: a working agent nobody watches gets its last tool call as its activity line", async () => {
  const { store, mock } = await v50();
  await until(() => store.agentView("worker-3")?.activity === "Edit src/api/routes.ts");
  // Idle and needs-you agents are not read for it.
  expect(mock.callsOf("agentTranscript").every((c) => c[0] === "a4")).toBe(true);
  mock.appendTranscript("worker-3", { id: "e5", kind: "tool_use", text: "", name: "Bash", input_summary: "npm test" }, { id: "e6", kind: "tool_result", text: "", ok: false, summary: "Error: Exit code 1" });
  await until(() => store.agentView("worker-3")?.activity === "Bash npm test", 8000);
  // Only the new page was read (from the cursor), not the whole log again.
  expect(mock.callsOf("agentTranscript").at(-1)).toEqual(["a4", "4", undefined]);
  store.stop();
});

test("task ledger: claim time and commit from events_history, then live task events; file count from the task's diff", async () => {
  const { store, mock } = await v4();
  expect(store.taskMeta("login-form")).toEqual({ claimedAt: null, claimedBy: null, doneAt: null, commit: null, files: null });
  mock.data.taskLedger = [{ task: "login-form", claimed_at: 1798786100, claimed_by: "a2", done_at: 1798786900, commit: "9f2c3e1" }];
  await store.refreshTaskLedger();
  await until(() => store.taskMeta("login-form").commit === "9f2c3e1");
  expect(store.taskMeta("login-form").claimedAt).toBe(1798786100 * 1000);
  mock.emit({ type: "ledger", family: "task", action: "claimed", kind: "task.claimed", task: "billing", agent: "a6", at: "2026-12-29T06:49:32Z" });
  await until(() => store.taskMeta("billing").claimedAt !== null);
  expect(store.taskMeta("billing")).toMatchObject({ claimedAt: 1798526972000, claimedBy: "a6", commit: null });
  mock.emit({ type: "ledger", family: "task", action: "done", kind: "task.done", task: "billing", agent: "a6", at: "2026-12-29T06:50:00Z", data: { commit: "abc1234" } });
  await until(() => store.taskMeta("billing").commit === "abc1234");
  expect(store.taskMeta("billing").doneAt).toBe(1798527000 * 1000);
  expect(await store.loadTaskFiles("billing")).toBe(countDiffFiles((await mock.diff("billing")) as string));
  expect(store.taskMeta("billing").files).not.toBe(null);
  store.stop();
});

test("countDiffFiles and ledgerSeconds", () => {
  expect(countDiffFiles("diff --git a/x b/x\n+1\ndiff --git a/y b/y\n-2\n")).toBe(2);
  expect(countDiffFiles("--- a/x\n+++ b/x\n@@\n")).toBe(1);
  expect(countDiffFiles("")).toBe(0);
  expect(ledgerSeconds(12)).toBe(12);
  expect(ledgerSeconds("1970-01-01T00:00:10Z")).toBe(10);
  expect(ledgerSeconds(null)).toBe(null);
});

test("trust dialog: a parsed 'Trust this folder?' counts in the Inbox with its own verb", () => {
  const trust = { kind: "question" as const, title: "Trust this folder?", question: "Trust this folder?", command: "/tmp/app", options: [{ key: "enter", label: "No, exit" }, { key: "down enter", label: "Yes, I trust this folder" }], raw_box: "" };
  expect(isTrustPrompt(trust)).toBe(true);
  expect(isTrustPrompt({ ...trust, title: "Question" })).toBe(false);
  const view = { id: "a1", name: "lead", role: "lead", harness: "claude", pane: "w1:p1", task: null, state: "needs-you", states: ["needs-you"], busy: false, needsInput: trust, confirm: null, unseen: false, lastOutputAt: null, hostState: "idle", stateSince: null, contextTokens: null, contextBudget: null, activity: null } as unknown as AgentView;
  const items = attentionItemsOf({ views: [view], tasks: [], reviewQueue: null, confirms: [], leaseRequests: [], now: 1 });
  expect(items.map((x) => [x.kind, x.verb])).toEqual([["question", "asks to trust this folder"]]);
  expect(countOf(items)).toBe(1);
  expect(activityOf(view, null)).toBe("Trust this folder?");
});

test("0.50: a slash command (Claude Code's command XML, a system event) is one /model item with its output", () => {
  // The jg-uji screenshot: `/model opus` from the composer's model menu.
  const events = [
    { id: "a", kind: "system", text: "<local-command-caveat>Caveat: The messages below were generated by the user while running local commands.</local-command-caveat>" },
    { id: "b", kind: "system", text: "<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args>opus</command-args>" },
    { id: "c", kind: "system", text: "<local-command-stdout>Set model to \u001b[1mOpus 5.5\u001b[22m and saved as your default for new sessions</local-command-stdout>" },
    { id: "d", kind: "user", text: "<command-name>/clear</command-name><command-args></command-args>" },
    { id: "e", kind: "system", text: "<local-command-stderr>No such command</local-command-stderr>" },
  ];
  const items = transcriptItemsOf(events);
  expect(items).toEqual([
    { type: "tool", name: "/model", target: "opus", output: ["Set model to Opus 5.5 and saved as your default for new sessions"], ok: true },
    { type: "tool", name: "/clear", target: null, output: ["No such command"], ok: false },
  ]);
  expect(localCommandOf("please run <command-name>/x</command-name>")).toBe(null);
  // A command is never a pending tool call (no permission box is matched to it).
  expect(pendingToolTarget(items)).toBe(null);
});

// ------------------------------------------------------- questions (question-reply)

test("0.50: a plain question takes the reply at once (agent_prompt answer), never queued; the state turns working", async () => {
  const { store, mock } = await v50();
  expect(isPlainQuestion(store.agentView("worker-2")?.needsInput)).toBe(true);
  expect(await store.prompt("worker-2", "okeh")).toBe("sent");
  expect(mock.callsOf("agentPrompt").at(-1)).toEqual(["worker-2", "okeh", undefined, { answer: true }]);
  expect(store.queue()["worker-2"]).toBe(undefined);
  // Optimistic: the question clears and the agent reads as working before the host's next state.
  expect(store.agentView("worker-2")?.needsInput).toBe(null);
  expect(store.agentView("worker-2")?.state).toBe("working");
  // A real host may answer `queued: true` for an answer (typed on the board's next round): no chip.
  mock.setAgentState("worker-2", "needs_input", { text: "Mau tim mengerjakan apa?", answer_keys: [] });
  await until(() => store.agentView("worker-2")?.needsInput?.question === "Mau tim mengerjakan apa?");
  mock.hostQueue.push({ id: 99, agent: "a3", name: "worker-2", sender: "operator", body: "docs", answer: true, status: "queued", position: 1 });
  await store.refreshHostQueue();
  expect(store.queue()["worker-2"]).toBe(undefined);
  store.stop();
});

test("0.50: a permission box still holds a message; a working agent still queues it", async () => {
  const { store, mock } = await v50();
  expect(await store.prompt("worker-1", "go on")).toBe("queued");
  expect(mock.callsOf("agentPrompt").at(-1)).toEqual(["worker-1", "go on", undefined]);
  expect(await store.prompt("worker-3", "and tests")).toBe("queued");
  store.stop();
});

test("0.50: a prompt the host queued while the agent worked is sent (send_now) once it asks a plain question", async () => {
  const { store, mock } = await v50();
  expect(await store.prompt("worker-3", "use sqlite")).toBe("queued");
  const id = store.queue()["worker-3"]!.hostId!;
  mock.setAgentState("worker-3", "needs_input", { text: "Which database?", answer_keys: [] });
  await until(() => mock.callsOf("agentPromptSendNow").some((c) => c[0] === id));
  await sleep(80);
  expect(mock.callsOf("agentPromptSendNow").filter((c) => c[0] === id).length).toBe(1);
  store.stop();
});

test("0.49: a plain question on the screen takes the reply at once (typed into the pane), not queued", async () => {
  const { store, mock } = await v4();
  expect(isPlainQuestion(store.agentView("worker-2")?.needsInput)).toBe(true);
  expect(await store.prompt("worker-2", "Postgres")).toBe("sent");
  expect(mock.callsOf("paneSend").at(-1)?.slice(1)).toEqual(["Postgres", true]);
  expect(store.queue()["worker-2"]).toBe(undefined);
  store.stop();
});

test("a plain question reaches the Inbox only unanswered: at once when not viewed, after the hold when viewed", async () => {
  // The host's state_since is whole seconds: a question can look up to 1s old at once, so the hold must be longer.
  const mock = MockBackend.v50();
  const store = createStore(mock, { ...FAST, model: { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, questionHoldMs: 1500, notify: () => undefined, setBadge: () => undefined } });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.agentFeatures() !== null);
  const inInbox = () => store.attention().some((x) => x.id === "question:worker-2");
  store.setFocusedAgent("worker-2");
  mock.setAgentState("worker-2", "needs_input", { text: "Which database?", answer_keys: [] });
  await until(() => store.agentView("worker-2")?.needsInput?.question === "Which database?");
  expect(inInbox()).toBe(false);
  // Still a needs-you agent (sidebar dot); only the Inbox item / nav count waits.
  expect(store.agentView("worker-2")?.state).toBe("needs-you");
  await until(() => inInbox(), 3000);
  // Not viewed: at once.
  store.setFocusedAgent(null);
  mock.setAgentState("worker-2", "needs_input", { text: "And the ORM?", answer_keys: [] });
  await until(() => store.agentView("worker-2")?.needsInput?.question === "And the ORM?");
  expect(inInbox()).toBe(true);
  store.stop();
});

test("held questions stay out of attentionItemsOf; the item's age is when it was asked", () => {
  const q = { kind: "question" as const, title: "Question", question: "Which?", options: [], raw_box: "" };
  const v = { id: "a", name: "ask", role: null, harness: "claude", pane: "p", task: null, state: "needs-you" as const, states: ["needs-you" as const], needsInput: q, confirm: null, unseen: false, lastOutputAt: null, activity: null };
  const base = { views: [v], tasks: [], reviewQueue: null, confirms: [], leaseRequests: [], now: 500_000 };
  expect(attentionItemsOf({ ...base, held: new Set(["ask"]) }).length).toBe(0);
  const it = attentionItemsOf({ ...base, askedAt: { ask: 100_000 } });
  expect([it[0].id, it[0].since]).toEqual(["question:ask", 100_000]);
  // A permission box is never held.
  const perm = { ...v, needsInput: { ...q, kind: "permission" as const, options: [{ key: "1", label: "Yes" }] } };
  expect(attentionItemsOf({ ...base, views: [perm], held: new Set(["ask"]) }).length).toBe(1);
});

test("structured prompts: plan approval and AskUserQuestion get a card; a plain question does not", () => {
  const planBox = { kind: "permission" as const, title: "Exit plan mode?", question: "Exit plan mode?", options: [{ key: "1", label: "Yes, and switch to default (ask each time) for this session" }, { key: "2", label: "No" }], raw_box: "" };
  // The real 0.51 host: generic keys and text; the rows come from the screen.
  const plan = needsInputOfHost({ text: "Claude Code needs your approval for the plan", answer_keys: ["1", "2", "3"] }, planBox, null, "ExitPlanMode");
  expect([plan.kind, plan.prompt, plan.options.map((o) => o.key)]).toEqual(["question", "plan", ["1", "2"]]);
  expect(isPlainQuestion(plan)).toBe(false);
  const pick = { kind: "question" as const, title: "Fruit", question: "Which fruit do you prefer?", options: ["Apple", "Banana", "Cherry", "Type something.", "Chat about this"].map((label, i) => ({ key: String(i + 1), label })), raw_box: "" };
  const ask = needsInputOfHost({ text: "Claude needs your permission", answer_keys: ["1", "2", "3"] }, pick, null, "AskUserQuestion");
  expect([ask.prompt, ask.options.length, ask.question]).toEqual(["choice", 5, "Which fruit do you prefer?"]);
  expect(structuredPromptOf(pick)).toBe("choice");
  expect(structuredPromptOf(planBox)).toBe("plan");
  // The real plain question: no kind, no keys.
  const plain = needsInputOfHost({ text: "Which color do you like?", answer_keys: [] });
  expect([plain.kind, plain.prompt ?? null, isPlainQuestion(plain)]).toEqual(["question", null, true]);
  // A permission prompt stays one, with the host's 0.51 row labels.
  const perm = needsInputOfHost({ text: "Claude needs your permission to use Bash", answer_keys: ["1", "2"], options: [{ key: "1", label: "Yes" }, { key: "2", label: "No" }], tool: "Bash" });
  expect([perm.kind, perm.options.map((o) => o.label)]).toEqual(["permission", ["Yes", "No"]]);
  expect(isPlainQuestion({ kind: "question", title: "Trust this folder?", question: "", options: [], raw_box: "" })).toBe(false);
});

test("questionChoices: quick replies only when the question lists 2 to 6 choices", () => {
  expect(questionChoices("Which database?\n1. **Postgres** — the default\n2. SQLite\n3. MySQL")).toEqual(["Postgres", "SQLite", "MySQL"]);
  expect(questionChoices("- red\n- blue")).toEqual(["red", "blue"]);
  expect(questionChoices("Mau tim mengerjakan apa?")).toEqual([]);
  expect(questionChoices("1. only one")).toEqual([]);
});

// ------------------------------------------------------- v6 needs-you (F3, F4, F8)

const TRUST_SCREEN = " Do you trust the files in this folder?\n\n /home/user/app\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit\n";

test("v6 F8: a blocked program_status counts only without a host state and until answered", () => {
  const pane = { id: "w1:p2", focused: false, program_status: { state: "blocked", seen: false, source: "agent", kind: "permission" } } as Pane;
  expect(agentStatesOf({ pane, now: 0 })[0]).toBe("needs-you");
  expect(agentStatesOf({ pane: { ...pane, program_status: { ...pane.program_status!, kind: "trust" } }, now: 0 })[0]).toBe("needs-you");
  // Answered from the app: the stale `blocked` no longer says needs you.
  expect(agentStatesOf({ pane, now: 0, answered: true })).not.toContain("needs-you");
  // A 0.50 host's state decides; the parsed screen (needsInput) still does.
  expect(agentStatesOf({ pane, now: 0, hostState: "working" })[0]).toBe("working");
  expect(agentStatesOf({ pane, now: 0, hostState: "working", needsInput: { kind: "permission", title: "Bash", question: "", options: [{ key: "1", label: "Yes" }], raw_box: "" } })[0]).toBe("needs-you");
});

test("v6 F4: which parsed screens count whatever the host says; the trust dialog's keys and card labels", () => {
  const plain = { kind: "question" as const, title: "Question", question: "Which one?", options: [], raw_box: "" };
  expect(isScreenBox(plain)).toBe(false);
  expect(isScreenBox({ ...plain, options: [{ key: "1", label: "A" }] })).toBe(true);
  expect(isScreenBox({ ...plain, kind: "permission" })).toBe(true);
  const trust = nativeParsers.detectNeedsInput(TRUST_SCREEN, "claude")!;
  expect(isTrustPrompt(trust)).toBe(true);
  expect(isScreenBox(trust)).toBe(true);
  expect(trustKeys(trust)).toEqual({ trust: "1", exit: "2" });
  const cursor = { ...trust, options: [{ key: "enter", label: "No, exit" }, { key: "down enter", label: "Yes, I trust this folder" }] };
  expect(trustKeys(cursor)).toEqual({ trust: "down enter", exit: "enter" });
  expect(trustKeys(plain)).toEqual({ trust: null, exit: null });
  expect(answerButtons(cursor).map((b) => [b.label, b.key])).toEqual([["Exit", "enter"], ["Trust this folder", "down enter"]]);
  expect(trustBannerText([])).toBe(null);
  expect(trustBannerText(["lead"])).toBe("lead waits for a trust prompt");
  expect(trustBannerText(["lead", "worker-1"])).toBe("2 agents wait for a trust prompt");
});

test("v6 F4: a permission box on a working agent's quiet screen is needs-you everywhere; answering clears it at once", async () => {
  const { store, mock } = await v50();
  expect(store.agentView("worker-3")?.state).toBe("working");
  // Stacked prompts after parallel tool calls: the host still says working, the screen shows a box.
  mock.setPaneText("w1:p4", V4_SCREENS.permission);
  await until(() => store.agentView("worker-3")?.state === "needs-you");
  const v = store.agentView("worker-3")!;
  expect(v.hostState).toBe("working");
  expect(v.needsInput?.kind).toBe("permission");
  expect(store.attentionIn("needs-you").some((x) => x.agent === "worker-3")).toBe(true);
  // One source: header (view.state), sidebar (view), board count and Inbox (attention) agree
  // (a review for the user is needs-you too, in the Inbox's reviews section).
  const needsYou = store.agentViews().filter((x) => x.state === "needs-you").map((x) => x.name).sort();
  const listed = [...store.attentionIn("needs-you"), ...store.attentionIn("reviews")].map((x) => x.agent);
  expect([...new Set(listed)].sort()).toEqual(needsYou);
  // Answered: the pill and the item leave before any re-read.
  mock.setPaneText("w1:p4", V4_SCREENS.working);
  await store.approve("worker-3", "1");
  expect(store.agentView("worker-3")?.state).toBe("working");
  expect(store.attentionIn("needs-you").some((x) => x.agent === "worker-3")).toBe(false);
  await sleep(150);
  expect(store.agentView("worker-3")?.needsInput).toBe(null);
  store.stop();
});

test("v6 F3: the trust dialog is needs-you with an Inbox item; Trust all sends each agent its trust key", async () => {
  const { store, mock } = await v50();
  mock.setPaneText("w1:p1", TRUST_SCREEN);
  await store.checkNeedsInput("w1:p1");
  await until(() => store.agentView("lead")?.state === "needs-you");
  expect(store.trustWaiting().map((v) => v.name)).toEqual(["lead"]);
  const item = store.attentionIn("needs-you").find((x) => x.agent === "lead");
  expect(item?.verb).toBe("asks to trust this folder");
  mock.setPaneText("w1:p1", V4_SCREENS.idle);
  const r = await store.trustAll();
  expect(r).toEqual({ trusted: ["lead"], failed: [] });
  expect(mock.callsOf("paneKeys").at(-1)).toEqual(["w1:p1", ["1"]]);
  expect(store.trustWaiting()).toEqual([]);
  expect(store.agentView("lead")?.state).not.toBe("needs-you");
  store.stop();
});

test("v6 F8: the sidebar subtitle drops a finished task", () => {
  const tasks = [
    { id: "tally-cli", title: "Tally", status: "done", assignee: "worker-1" },
    { id: "docs", title: "Docs", status: "running", assignee: "worker-1" },
  ];
  const store = { reviewQueue: () => null, tasks: () => tasks } as never;
  expect(roleTask(store, "worker-1", "worker", "tally-cli")).toBe(null);
  expect(roleTask(store, "worker-1", "worker", "docs")).toBe("docs");
});

test("v6 F8: a re-read right after an answer that still shows the same box does not bring the card back", async () => {
  const { store, mock } = await v50();
  mock.setPaneText("w1:p1", TRUST_SCREEN);
  await store.checkNeedsInput("w1:p1");
  await until(() => store.agentView("lead")?.state === "needs-you");
  await store.approve("lead", "1");
  // Claude is still redrawing: the dialog is on the screen a moment longer.
  await store.checkNeedsInput("w1:p1");
  expect(store.agentView("lead")?.needsInput).toBe(null);
  expect(store.trustWaiting()).toEqual([]);
  store.stop();
});

// ---------------------------------------------------------------- perf C2 C3 C6 (design/v6-PERF.md)

test("perf C3: mergeScrollback continues the kept scrollback from a window of the last lines", () => {
  const lines = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `line ${from + i}`);
  const bottom = ["", "> _", "status: working"];
  const prev = [...lines(0, 40), ...bottom.map((l) => l + " old"), ...Array(5).fill("~")].join("\n");
  // The window repeats lines up to prev's stable part (above the 8 volatile bottom lines) and goes on.
  const win = [...lines(20, 48), ...bottom].join("\n");
  const merged = mergeScrollback(prev, win)!;
  expect(merged.split("\n")).toEqual([...lines(0, 48), ...bottom]);
  // More new output than the window holds (no overlap), a clear, or a redraw above the bottom: null.
  expect(mergeScrollback(prev, [...lines(100, 130), ...bottom].join("\n"))).toBe(null);
  expect(mergeScrollback(prev, ["fresh", ...bottom].join("\n"))).toBe(null);
  expect(mergeScrollback(prev, [...lines(20, 30), "rewritten", ...lines(31, 48)].join("\n"))).toBe(null);
  // Too little kept text, or a blank anchor: read it whole.
  expect(mergeScrollback("a\nb", "a\nb\nc")).toBe(null);
  expect(mergeScrollback([...lines(0, 4), ...Array(12).fill("")].join("\n"), "x")).toBe(null);
});

test("perf C3: a scrollback transcript reads 400 lines once, then 100-line deltas at 1 Hz", async () => {
  const { store, mock } = await v4({ scrollbackPollMs: 1000 });
  const reads = () => mock.callsOf("paneRead").filter((a) => a[0] === "w1:p4" && a[2] !== true);
  const before = reads().length;
  const stop = store.watchTranscript("worker-3");
  await until(() => store.transcript("worker-3").length > 0);
  mock.appendPane("w1:p4", "\n● Bash(npm test)\n  ⎿  Error: Exit code 1\n");
  await until(() => store.transcript("worker-3").some((i) => i.type === "tool" && i.name === "Bash"));
  await sleep(1200);
  const mine = reads().slice(before);
  expect(mine[0][1]).toBe(400);
  expect(mine.slice(1).every((a) => a[1] === 100 || a[1] === 400)).toBe(true);
  expect(mine.some((a) => a[1] === 100)).toBe(true);
  // ≈1 Hz, not the store's 4 Hz visible-pane poll (the old path: store.watchPane).
  const span = mine.length;
  expect(span).toBeLessThanOrEqual(6);
  stop();
  const n = reads().length;
  await sleep(1200);
  expect(reads().length).toBe(n);
  store.stop();
});

test("perf C6: views keep their objects when nothing changed; other panes' output is neither recorded nor parsed", async () => {
  const { store, mock } = await v4();
  mock.outputEvents = true;
  // The board TUI's pane (no agent's): the mock's panes are all agents', so its event names a new id.
  const other = { id: "w1:p99" };
  expect(store.agentViews().some((v) => v.pane === other.id)).toBe(false);
  await sleep(150);
  const a = store.agentViews();
  const screens = () => mock.callsOf("paneRead").filter((x) => x[0] === other.id).length;
  const n = screens();
  mock.emit({ type: "pane_change", what: "output", pane: other.id, tab: null, workspace: null, project: null, raw: {} });
  mock.emit({ type: "pane_change", what: "program_status_changed", pane: other.id, tab: null, workspace: null, project: null, raw: {} });
  await sleep(200);
  expect(store.lastOutput()[other.id]).toBe(undefined);
  expect(screens()).toBe(n);
  // Ticks and unrelated events rebuild nothing: the same list, the same objects.
  expect(store.agentViews()).toBe(a);
  // An agent pane's output is recorded (at most once per stamp interval).
  mock.appendPane("w1:p4", "\n● Read(src/a.ts)\n");
  await until(() => store.lastOutput()["w1:p4"] !== undefined);
  const w3 = store.agentView("worker-3");
  const unchanged = store.agentViews().filter((v) => v.name !== "worker-3");
  expect(unchanged.every((v) => a.includes(v))).toBe(true);
  expect(w3?.lastOutputAt).toBe(store.lastOutput()["w1:p4"]);
  store.stop();
});

test("perf C2: a new needs_input is parsed at once, not after quietMs", async () => {
  const { store, mock } = await v50({ quietMs: 5000, recheckMs: 60_000 });
  await sleep(100);
  const screens = () => mock.callsOf("paneRead").filter((a) => a[0] === "w1:p4" && a[2] === true).length;
  const n = screens();
  mock.setAgentState("worker-3", "needs_input", { text: "Allow Bash(npm test)?", answer_keys: ["y", "n"] });
  await until(() => screens() > n, 1500);
  store.stop();
});

test("a pane that goes away takes the model's per-pane caches with it (team restart leak, stable-robustness)", async () => {
  const { mock, store } = await v4();
  const stop = store.watchTranscript("worker-3");
  await until(() => store.transcript("worker-3").length > 0);
  const pane = store.agentView("worker-3")!.pane!;
  expect(store.diagSizes()["model.transcripts"]).toBeGreaterThan(0);
  const before = store.diagSizes();
  await mock.paneClose(pane);
  await store.refreshAll();
  await until(() => !store.panes().some((p) => p.id === pane));
  await until(() => store.diagSizes()["model.transcripts"] < before["model.transcripts"]);
  expect(Object.keys(store.needsInputByPane())).not.toContain(pane);
  expect(Object.keys(store.lastOutput())).not.toContain(pane);
  stop();
  store.stop();
});

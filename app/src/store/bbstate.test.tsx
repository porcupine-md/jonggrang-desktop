// STABLE bug bash, store side (bb-state): one busy signal (BB-01, BB-H2), the task record after
// an approve (BB-02), approval tasks under Reviews and never done (BB-07), a live latency
// (BB-11) and the shared task-step model (BB-12, BB-13).
import { expect, test } from "nsh/test";
import { attentionItemsOf, busyOf, createStore, MockBackend, taskStepLabel, taskStepsOf, type AgentView, type Pane } from "./index";
import { attentionCountOf, REVIEWER_VERB } from "./agentModel";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20, paneRefreshMs: 10 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("BB-01: busyOf is host working, a host-held prompt, a tool call after the idle, or the pane's program", () => {
  const now = 1_800_000_000_000;
  const secs = now / 1000;
  const base = { pane: null, agentStatus: "idle", now };
  expect(busyOf({ ...base, hostState: "working" })).toBe(true);
  expect(busyOf({ ...base, hostState: "idle", stateSince: secs - 60 })).toBe(false);
  // BB-H2: the host says idle, but a tool call came after it (the long command runs).
  expect(busyOf({ ...base, hostState: "idle", stateSince: secs - 30, lastTool: { name: "Bash", at: secs - 26 } })).toBe(true);
  // The tool call is older than the idle: the turn ended.
  expect(busyOf({ ...base, hostState: "idle", stateSince: secs - 20, lastTool: { name: "Bash", at: secs - 26 } })).toBe(false);
  // The host holds a queued prompt: it thinks the agent is busy.
  expect(busyOf({ ...base, hostState: "idle", hostQueued: true })).toBe(true);
  // ...but never while it needs input, and never once a Stop showed its interrupt.
  expect(busyOf({ ...base, hostState: "needs_input", hostQueued: true })).toBe(false);
  expect(busyOf({ ...base, hostState: "working", stopped: true })).toBe(false);
  const pane = { id: "p", focused: false, program_status: { state: "working", seen: false, source: "osc7501" } } as Pane;
  expect(busyOf({ ...base, pane, hostState: "idle" })).toBe(true);
});

test("BB-01: the view's state and busy agree: a host idle during a command reads Working, Stop shows", async () => {
  const mock = MockBackend.v50();
  const store = createStore(mock, { ...FAST, model: { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, notify: () => undefined, setBadge: () => undefined } });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.agentFeatures() !== null && store.agentViews().length > 0);
  const name = "worker-3";
  const a = mock.data.board.agents.find((x) => x.name === name)! as { state?: string; state_since?: number; last_tool?: unknown };
  const since = Math.floor(Date.now() / 1000) - 30;
  a.state = "idle";
  a.state_since = since;
  await store.refreshTeam();
  await until(() => store.agentView(name)?.hostState === "idle");
  expect(store.agentView(name)!.busy).toBe(false);
  expect(store.agentView(name)!.state).not.toBe("working");
  // BB-H2: a tool call after the idle: the same view reads Working and busy (Stop, queue, Esc).
  a.last_tool = { name: "Bash", input_summary: "python3 -c 'import time; time.sleep(40)'", at: since + 4 };
  await store.refreshTeam();
  await until(() => store.agentView(name)?.state === "working");
  expect(store.agentView(name)!.busy).toBe(true);
  store.stop();
});

test("BB-07: approval tasks are listed under Reviews, reviewer-held ones not counted; never done", () => {
  const view = (name: string, status: string): AgentView =>
    ({ id: name, name, role: "worker", harness: "claude", pane: `p-${name}`, task: { id: `t-${name}`, title: "T", status, assignee: name }, state: "done", states: ["done"], needsInput: null, confirm: null, unseen: true, lastOutputAt: null, activity: null }) as AgentView;
  const tasks = [
    { id: "t-w1", title: "Count", status: "approval" as const, assignee: "w1" },
    { id: "t-w2", title: "Notes", status: "approval" as const, assignee: "w2" },
    { id: "t-w3", title: "Hello", status: "done" as const, assignee: "w3" },
  ];
  const items = attentionItemsOf({
    views: [view("w1", "approval"), view("w2", "approval"), view("w3", "done")],
    tasks,
    reviewQueue: {
      reviewers: [{ agent: "rev", lane: "code" }],
      approvals: [
        { task: "t-w1", title: "Count", assignee: "w1", lanes: [{ lane: "code", approved: false, reviewer: "rev" }] },
        // BB-02: approved here, the queue not read again yet.
        { task: "t-w3", title: "Hello", assignee: "w3", lanes: [{ lane: "code", approved: false }] },
      ],
    } as never,
    confirms: [],
    leaseRequests: [],
    now: 0,
  });
  const reviews = items.filter((x) => x.section === "reviews").map((x) => x.task?.id);
  expect(reviews.sort()).toEqual(["t-w1", "t-w2"]);
  expect(items.find((x) => x.task?.id === "t-w1")!.verb).toBe(REVIEWER_VERB);
  // The done row is the done task only: an approval task is never labelled done.
  expect(items.filter((x) => x.section === "done").map((x) => x.task?.id)).toEqual(["t-w3"]);
  // The reviewer agent's lane waits for nobody here; the unlisted approval counts.
  expect(attentionCountOf(items)).toBe(1);
});

test("BB-02: after Approve the task record, the reviews and the queue are read again at once", async () => {
  const mock = new MockBackend();
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null);
  mock.deltas = false;
  const task = mock.callsOf("task").length;
  await store.reviewApprove("api-auth");
  await until(() => mock.callsOf("task").length > task);
  await until(() => store.tasks().find((t) => t.id === "api-auth")?.status === "done");
  expect(store.reviews().some((t) => t.id === "api-auth")).toBe(false);
  store.stop();
});

test("BB-11: the footer latency is timed again while online", async () => {
  const mock = new MockBackend();
  const store = createStore(mock, { ...FAST, latencyPingMs: 30 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.latencyMs() !== null);
  const n = mock.callsOf("hostInfo").length;
  await until(() => mock.callsOf("hostInfo").length >= n + 2);
  store.stop();
  const after = mock.callsOf("hostInfo").length;
  await new Promise((r) => setTimeout(r, 100));
  expect(mock.callsOf("hostInfo").length).toBe(after);
});

test("BB-12/13: one task-step model; approval is In review, never Done", () => {
  expect(taskStepsOf("approval").map((s) => `${s.id}:${s.state}`)).toEqual(["work:ok", "gate:ok", "review:running", "done:pending"]);
  expect(taskStepsOf("done").every((s) => s.state === "ok")).toBe(true);
  expect(taskStepsOf("review").find((s) => s.id === "gate")!.state).toBe("failed");
  expect(taskStepsOf("blocked")[0]).toEqual({ id: "work", label: "Blocked", state: "failed" });
  expect(taskStepLabel("approval")).toBe("In review");
  expect(taskStepLabel("done")).toBe("Done");
});

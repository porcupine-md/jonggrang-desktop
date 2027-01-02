// The client store over the mock backend: connect, snapshots, the event
// loop (ledger → team re-fetch, candi → slice re-fetch, reset → all), the
// pane poller, the unread set and read-only mode. Plus the native module
// surface the store relies on.
import { Jg } from "jonggrang-native";
import { expect, test } from "nsh/test";
import { diffText, nativePaneStream, nativePair, type PaneWatchApi, type PairApi } from "./backend";
import { applyDelta, applyTaskEvent } from "./delta";
import { TwoSessionHost } from "./realHost";
import { shortReason } from "./store";
import { errorText, isTeamNotRunning, TEAM_NOT_RUNNING } from "../ui/errors";
import { openNewShell } from "../screens/overlays/menus";
import type { NavItem, ShellApi } from "../screens/types";
import { createStore, EVENT_KINDS, findProject, isPairCancelled, isProjectAmbiguous, MockBackend, projectOfPane, projectWorkspace, realHostBackend, mockData, kindOf, type PendingConfirm, type AgentSummary, type AgentUsage, type Board, type JgEvent, type PaneStreamEvent } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20, paneRefreshMs: 10 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function connected() {
  const mock = new MockBackend();
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.panes().length > 0);
  return { mock, store };
}

test("connects and loads every snapshot", async () => {
  const { mock, store } = await connected();
  expect(store.conn().machine).toBe("devbox");
  expect(store.mode()).toBe("full");
  expect(store.canAct()).toBe(true);
  expect(store.projects()[0].name).toBe("app");
  expect(store.session()).toBe("main");
  expect(store.tasks().map((t) => t.id)).toContain("login-form");
  expect(store.agents()).toHaveLength(3);
  expect(store.reviews().map((t) => t.id)).toEqual(["api-auth"]);
  expect(store.workspaces()).toHaveLength(2);
  expect(store.focusedWorkspace()?.id).toBe("w1");
  expect(store.tabs()).toHaveLength(2);
  expect(mock.callsOf("connect")[0]).toEqual(["devbox", "app"]);
  // The event loop long-polls the store's kinds.
  await until(() => mock.callsOf("nextEvents").length > 0);
  expect(mock.callsOf("nextEvents")[0][1]).toContain("task");
  store.stop();
});

test("ledger events without a delta (pre-0.48 host) re-fetch the board; actions update it", async () => {
  const { mock, store } = await connected();
  mock.deltas = false;
  const before = mock.callsOf("teamStatus").length;
  await store.reviewApprove("api-auth");
  await until(() => store.tasks().find((t) => t.id === "api-auth")?.status === "done");
  // BB-02: the task record is patched from task_get right after the call; the delta-less event
  // still re-reads team_status.
  await until(() => mock.callsOf("teamStatus").length > before);
  expect(store.reviews()).toHaveLength(0);
  expect(store.pending()).toHaveLength(0);

  await store.taskAdd({ id: "new-one", title: "New one" });
  await until(() => store.tasks().some((t) => t.id === "new-one"));
  store.stop();
});

test("delta-less task events move the card from the event itself, before team_status (latency-052)", async () => {
  const mock = new MockBackend();
  // A debounce far past the test's waits: the move must not come from a team_status re-read.
  const store = createStore(mock, { ...FAST, teamDebounceMs: 60_000 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null);
  mock.deltas = false;
  const reads = mock.callsOf("teamStatus").length;
  // The host's board is not changed: only the event can move the card.
  mock.ledger("task", "claimed", "docs", "a2");
  await until(() => store.tasks().find((t) => t.id === "docs")?.status === "claimed");
  const docs = store.tasks().find((t) => t.id === "docs")!;
  // team_status names the assignee; the event carries the agent id.
  expect(docs.assignee).toBe("worker-1");
  expect(docs.deps).toEqual(["api-auth"]);
  expect(store.board()!.agents.find((a) => a.id === "a2")!.task).toBe("docs");
  mock.ledger("task", "approval", "docs", "a2");
  await until(() => store.reviews().some((t) => t.id === "docs"));
  expect(store.board()!.agents.find((a) => a.id === "a2")!.task).toBe(null);
  expect(mock.callsOf("teamStatus").length).toBe(reads);
  store.stop();
});

test("applyTaskEvent: statuses by kind, assignee rules, new cards, and kinds it leaves to team_status", () => {
  const board = mockData().board;
  const ev = (kind: string, task: string, agent?: string, data?: unknown): Extract<JgEvent, { type: "ledger" }> => ({
    type: "ledger",
    family: "task",
    action: kind.slice(5),
    kind,
    task,
    agent,
    data,
  });
  const st = (b: Board | null, id: string) => b?.tasks.find((t) => t.id === id);
  expect(st(applyTaskEvent(board, ev("task.claimed", "docs", "a2")), "docs")).toMatchObject({ status: "claimed", assignee: "worker-1" });
  // task.blocked / task.cancelled name who did it, not the assignee.
  const claimed = applyTaskEvent(board, ev("task.claimed", "docs", "a2"))!;
  expect(st(applyTaskEvent(claimed, ev("task.blocked", "docs", "a1")), "docs")).toMatchObject({ status: "blocked", assignee: "worker-1" });
  expect(st(applyTaskEvent(claimed, ev("task.cancelled", "docs", "a1")), "docs")).toMatchObject({ status: "cancelled", assignee: null });
  expect(st(applyTaskEvent(claimed, ev("task.queued", "docs")), "docs")).toMatchObject({ status: "queued", assignee: null });
  expect(st(applyTaskEvent(claimed, ev("task.done", "docs", "a2")), "docs")).toMatchObject({ status: "done", assignee: "worker-1" });
  // A new task from task.added's title; an unknown task of another kind needs team_status.
  expect(st(applyTaskEvent(board, ev("task.added", "fresh", "a1", { title: "Fresh" })), "fresh")).toMatchObject({ title: "Fresh", status: "queued" });
  expect(applyTaskEvent(board, ev("task.claimed", "nope", "a2"))).toBe(null);
  // Kinds that change no status, events with a delta, and other families are not patched here.
  expect(applyTaskEvent(board, ev("task.note", "docs", "a2"))).toBe(null);
  expect(applyTaskEvent(board, { ...ev("task.claimed", "docs", "a2"), data: { delta: { task: null } } })).toBe(null);
  expect(applyTaskEvent(board, { ...ev("task.claimed", "docs", "a2"), family: "review" })).toBe(null);
  // Nothing new: the same board back.
  expect(applyTaskEvent(claimed, ev("task.claimed", "docs", "a2"))).toBe(claimed);
});

test("candi events re-fetch their slice; reset re-fetches everything", async () => {
  const { mock, store } = await connected();
  mock.data.workspaces.push({ id: "w3", number: 3, label: "new", focused: false, project: null });
  mock.emit({ type: "workspace", action: "created", workspace: "w3" });
  await until(() => store.workspaces().length === 3);

  mock.data.board.tasks.push({ id: "silent", title: "Added while offline", status: "queued" });
  mock.reset();
  await until(() => store.tasks().some((t) => t.id === "silent"));
  store.stop();
});

test("agent status changes patch panes and mark hidden ones unread", async () => {
  const { mock, store } = await connected();
  store.setVisiblePanes(["w1:p1"]);
  mock.emit(
    { type: "agent_status", pane: "w1:p2", workspace: "w1", status: "done", from: "working" },
    { type: "agent_status", pane: "w1:p1", workspace: "w1", status: "blocked", from: "idle" },
  );
  await until(() => store.panes().find((p) => p.id === "w1:p2")?.agent?.status === "done");
  // p1 is on screen: not unread.
  expect(store.unread()).toEqual(["w1:p2"]);
  expect(store.unreadByWorkspace()).toEqual({ w1: 1 });
  store.setVisiblePanes(["w1:p2"]);
  expect(store.unread()).toEqual([]);
  store.stop();
});

test("onEvents: listeners see batches before the store applies them, late ones get the ring buffer", async () => {
  const mock = new MockBackend();
  const store = createStore(mock, { ...FAST, eventBuffer: 2 });
  const early: string[] = [];
  const seenStatus: (string | undefined)[] = [];
  store.onEvents((events) => {
    for (const e of events) {
      early.push(e.type);
      // Called before apply: the pane still has its old status.
      if (e.type === "agent_status") seenStatus.push(store.panes().find((p) => p.id === e.pane)?.agent?.status);
    }
  });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.panes().length > 0);
  const before = store.panes().find((p) => p.id === "w1:p2")?.agent?.status;

  mock.emit({ type: "agent_status", pane: "w1:p2", workspace: "w1", status: "done", from: "working" });
  await until(() => store.panes().find((p) => p.id === "w1:p2")?.agent?.status === "done");
  expect(early).toEqual(["agent_status"]);
  expect(seenStatus).toEqual([before]);

  mock.emit({ type: "tab", action: "renamed", tab: "w1:t1" });
  await until(() => early.length === 2);
  mock.emit({ type: "pane", action: "focused", pane: "w1:p1" });
  await until(() => early.length === 3);
  // Bounded: only the last 2 batches are kept, oldest first, with receive times.
  const recent = store.recentEvents();
  expect(recent.map((b) => b.events[0].type)).toEqual(["tab", "pane"]);
  expect(recent[0].at).toBeLessThanOrEqual(recent[1].at);

  // A late subscriber gets the buffer replayed (unless replay: false), then live batches.
  const late: string[] = [];
  const off = store.onEvents((events) => late.push(...events.map((e) => e.type)));
  const live: string[] = [];
  store.onEvents((events) => live.push(...events.map((e) => e.type)), { replay: false });
  expect(late).toEqual(["tab", "pane"]);
  expect(live).toEqual([]);
  off();
  mock.emit({ type: "workspace", action: "focused", workspace: "w2" });
  await until(() => live.length === 1);
  expect(late).toEqual(["tab", "pane"]);

  // A throwing listener is reported and does not stop the loop.
  store.onEvents(() => {
    throw new Error("listener broke");
  }, { replay: false });
  mock.emit({ type: "tab", action: "focused", tab: "w1:t2" });
  await until(() => live.length === 2);
  expect(store.lastError()).toContain("listener broke");

  store.disconnect();
  expect(store.recentEvents()).toEqual([]);
  store.stop();
});

test("a lost connection never toasts from background work; one this app closed never toasts (stable-robustness)", async () => {
  const { mock, store } = await connected();
  let throwing: string | null = null;
  store.onEvents(() => {
    if (throwing) throw new Error(throwing);
  }, { replay: false });
  // Background work (a listener, a transcript read) cut off by the operator child ending: banner, not toast.
  for (const text of [
    "connection closed: [exited] the operator server of this computer ended (killed by signal 9)",
    "host unreachable: [unreachable] this computer did not answer within 30s",
    "offline: connection closed: the operator server ended",
    "not online (connecting)",
  ]) {
    throwing = text;
    mock.emit({ type: "tab", action: "focused", tab: "w1:t2" });
    await until(() => store.backgroundError()?.text === text);
    expect(store.lastError()).toBe(null);
  }
  throwing = null;
  // An action the user took when the child died: it did fail, so it toasts.
  mock.failures.paneFocus = "connection closed: [exited] the operator server of this computer ended (exit code 1)";
  await expect(store.paneFocus("w1:p1")).rejects.toThrow("exited");
  expect(store.lastError()).toContain("exited");
  store.clearError();
  // Cut off by this app's own close (a reconnect, a session switch, the first-run probe): never a toast.
  mock.failures.paneFocus = "connection closed: closed by this client";
  await expect(store.paneFocus("w1:p1")).rejects.toThrow("closed by this client");
  expect(store.lastError()).toBe(null);
  expect(store.backgroundError()!.text).toContain("closed by this client");
  store.stop();
});

test("pane poller reads watched panes, faster when visible", async () => {
  const { mock, store } = await connected();
  const stopA = store.watchPane("w1:p1");
  const stopB = store.watchPane("w1:p2");
  store.setVisiblePanes(["w1:p1"]);
  await until(() => store.paneText()["w1:p1"] !== undefined && store.paneText()["w1:p2"] !== undefined);
  mock.setPaneText("w1:p1", "fresh output");
  await until(() => store.paneText()["w1:p1"] === "fresh output");
  await new Promise((r) => setTimeout(r, 400));
  const reads = (id: string) => mock.callsOf("paneRead").filter((a) => a[0] === id).length;
  expect(reads("w1:p1")).toBeGreaterThan(reads("w1:p2"));
  stopA();
  stopB();
  const n = mock.callsOf("paneRead").length;
  await new Promise((r) => setTimeout(r, 200));
  expect(mock.callsOf("paneRead").length).toBe(n);
  store.stop();
});

test("read-only mode refuses actions; errors land in lastError", async () => {
  const { mock, store } = await connected();
  mock.setConn({ mode: "read-only" });
  await until(() => store.mode() === "read-only");
  expect(store.canAct()).toBe(false);
  await expect(store.agentStop("worker-1")).rejects.toThrow("read-only");
  expect(mock.callsOf("agentStop")).toHaveLength(0);

  mock.setConn({ mode: "full" });
  await until(() => store.canAct());
  mock.failures.paneFocus = "no pane w9:p9 in this operator's scope (see pane_list)";
  await expect(store.paneFocus("w9:p9")).rejects.toThrow("no pane");
  expect(store.lastError()).toContain("no pane");
  store.stop();
});

test("background failures are a quiet status, never lastError; project_ambiguous never toasts (v5 open item 4)", async () => {
  const { mock, store } = await connected();
  // A snapshot (background polling) that fails: backgroundError, counted; no toast.
  mock.failures.workspaces = "candi is not running (no socket at sessions/send-e2e)";
  await store.refreshAll();
  expect(store.lastError()).toBe(null);
  expect(store.backgroundError()!.text).toContain("candi is not running");
  expect(store.backgroundError()!.count).toBe(1);
  await store.refreshAll();
  expect(store.backgroundError()!.count).toBe(2);
  delete mock.failures.workspaces;
  store.clearBackgroundError();
  expect(store.backgroundError()).toBe(null);
  // The host asking which project is not the user's error, even from an action.
  mock.failures.paneFocus = "project_ambiguous: Project is ambiguous; pass project";
  await expect(store.paneFocus("w1:p1")).rejects.toThrow("ambiguous");
  expect(store.lastError()).toBe(null);
  expect(store.backgroundError()!.text).toContain("ambiguous");
  // A failed action the user took still toasts.
  mock.failures.paneFocus = "no pane w9:p9";
  await expect(store.paneFocus("w9:p9")).rejects.toThrow("no pane");
  expect(store.lastError()).toContain("no pane");
  store.stop();
});

test("the open project's failing refresh sets refreshStale after N in a row; a success clears it; Retry reads again", async () => {
  const mock = new MockBackend();
  const store = createStore(mock, { ...FAST, staleAfterFailures: 3, staleAfterMs: 60000, staleRetryMs: 60000 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null);
  expect(store.refreshStale()).toBe(null);
  mock.failures.teamStatus = "internal: team_status failed\nsecond line";
  await expect(store.refreshTeam()).rejects.toThrow("team_status failed");
  await expect(store.refreshTeam()).rejects.toThrow();
  // Two failures: still quiet (the board keeps its last data).
  expect(store.refreshStale()).toBe(null);
  expect(store.tasks().length).toBeGreaterThan(0);
  await expect(store.refreshTeam()).rejects.toThrow();
  expect(store.refreshStale()).toMatchObject({ project: "app", reason: "team_status failed", count: 3 });
  expect(store.lastError()).toBe(null);
  // Retry while it still fails keeps the banner; once team_status answers it clears.
  await store.retryRefresh();
  expect(store.refreshStale()!.count).toBe(4);
  delete mock.failures.teamStatus;
  await store.retryRefresh();
  expect(store.refreshStale()).toBe(null);
  store.stop();
});

test("refreshStale shows after staleAfterMs of failures, and the store reads team_status again by itself", async () => {
  const mock = new MockBackend();
  const store = createStore(mock, { ...FAST, staleAfterFailures: 99, staleAfterMs: 80, staleRetryMs: 30 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null);
  mock.failures.teamStatus = "team_status timed out";
  const before = mock.callsOf("teamStatus").length;
  await expect(store.refreshTeam()).rejects.toThrow();
  expect(store.refreshStale()).toBe(null);
  await until(() => store.refreshStale() !== null);
  expect(mock.callsOf("teamStatus").length).toBeGreaterThan(before + 1);
  // The retry loop clears it by itself once the host answers.
  delete mock.failures.teamStatus;
  await until(() => store.refreshStale() === null);
  store.stop();
});

test("shortReason: first line, no code prefix, capped", () => {
  expect(shortReason("internal: boom\nstack")).toBe("boom");
  expect(shortReason("x".repeat(100)).length).toBe(80);
  expect(shortReason("")).toBe("unknown error");
});

test("disconnect clears host state; pairing adds a machine", async () => {
  const { store } = await connected();
  store.disconnect();
  await until(() => store.conn().state === "idle");
  expect(store.online()).toBe(false);
  expect(store.board()).toBeNull();
  await store.pair("jgt1abc", "1234", "laptop");
  expect(store.machines().map((m) => m.name)).toContain("laptop");
  await expect(store.pair("jgt1abc", "bad")).rejects.toThrow("refused");
  store.stop();
});

test("kindOf maps decoded events back to host kinds", () => {
  expect(kindOf({ type: "pane", action: "focused" })).toBe("pane.focused");
  expect(kindOf({ type: "agent_status" })).toBe("pane.agent_status_changed");
  expect(kindOf({ type: "ledger", family: "task", action: "done", kind: "task.done" })).toBe("task.done");
});

test("native Jg: not connected until connect, state JSON is readable", async () => {
  expect(typeof Jg.mockMode()).toBe("boolean");
  const st = JSON.parse(Jg.connState());
  expect(st.state).toBe("idle");
  await expect(Jg.teamStatus()).rejects.toThrow("not connected");
  expect(() => Jg.inspectUri("nope")).toThrow();
});

test("void mock calls resolve instead of throwing in clone()", async () => {
  const mock = new MockBackend();
  const before = (await mock.machines()).length;
  expect(await mock.forget("devbox")).toBe(undefined);
  expect((await mock.machines()).length).toBe(before - 1);
  expect(mock.callsOf("forget")[0]).toEqual(["devbox"]);
});

test("0.48: layout, unseen, host info, git, pane stream and pairing progress on the mock", async () => {
  const { mock, store } = await connected();
  await until(() => store.hostInfo() !== null && store.tools().length > 0);
  expect(store.hostInfo()?.version).toBe("0.48.0");
  expect(store.grant()?.mode).toBe("full");
  const l = await store.loadLayout("w1:t1");
  expect(l?.root.children?.[1].children?.map((c) => c.pane)).toEqual(["w1:p2", "w1:p3"]);
  const r = await store.splitResize("w1:p1", 0.7);
  expect(r.root.ratio).toBe(0.7);
  mock.setAgentStatus("w1:p2", "done");
  await until(() => store.unseenPanes().includes("w1:p2"));
  await until(() => store.panes().find((p) => p.id === "w1:p2")?.unseen === true);
  store.markSeen("w1:p2");
  await until(() => mock.callsOf("markSeen").length === 1);
  const g = await store.refreshGit();
  expect(g.unstaged.map((c) => c.path)).toContain("src/login/Form.tsx");
  expect((await store.gitDiff({ against: "unstaged" })).files[0].hunks[0].lines.length).toBeGreaterThan(3);
  const events: string[] = [];
  const stop = store.streamPane("w1:p2", (e) => events.push(e.type === "data" ? `data:${e.text}` : e.type));
  await until(() => events[0] === "snapshot");
  mock.appendPane("w1:p2", "⏺ Bash(ls)\n");
  await until(() => events.length === 2);
  expect(events[1]).toContain("\x1b[32m⏺");
  stop();
  expect(mock.streamCount("w1:p2")).toBe(0);
  const steps: string[] = [];
  const m = await store.pairWithProgress({ ticket: "jgt1x", code: "123456", name: "lab" }, (s) => steps.push(s.step)).done;
  expect(m.name).toBe("lab");
  expect(steps).toEqual(["connecting", "waiting_for_approval", "approved"]);
  mock.tools = mock.tools.filter((t) => t !== "git_status");
  await expect(store.refreshGit()).rejects.toThrow("unsupported:");
  store.stop();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("(a) ledger deltas patch tasks, leases, agents and approvals without re-fetching team_status", async () => {
  const { mock, store } = await connected();
  await sleep(50);
  const before = mock.callsOf("teamStatus").length;

  // A task status change (mock events carry data.delta).
  await store.reviewApprove("api-auth");
  await until(() => store.tasks().find((t) => t.id === "api-auth")?.status === "done");
  expect(store.reviews()).toHaveLength(0);
  await store.taskAdd({ id: "new-one", title: "New one" });
  await until(() => store.tasks().some((t) => t.id === "new-one"));

  // Leases replace the task's old ones; the agent's current task follows the task.
  mock.data.board.leases = [{ glob: "src/login/form.tsx", holder: "worker-1", task: "login-form" }];
  mock.ledger("lease", "acquired", "login-form", "worker-1");
  await until(() => store.board()!.leases.some((l) => l.glob === "src/login/form.tsx"));
  expect(store.board()!.leases.filter((l) => l.task === "login-form").map((l) => l.glob)).toEqual(["src/login/form.tsx"]);
  expect((store.agents().find((a) => a.name === "worker-1") as AgentSummary).task).toBe("login-form");

  // Back to approval: into the approval list, and no longer worker-1's current task.
  mock.setTaskStatus("login-form", "approval", "task", "submitted");
  await until(() => store.reviews().some((t) => t.id === "login-form"));
  expect((store.agents().find((a) => a.name === "worker-1") as AgentSummary).task).toBe(null);

  // Agent deltas merge: name/status always, other fields when present, extras kept.
  const w1 = mock.data.board.agents.find((a) => a.name === "worker-1")!;
  Object.assign(w1, { status: "blocked", usage: { tokens: 42 } });
  mock.ledger("agent", "updated", undefined, "worker-1");
  await until(() => store.agents().find((a) => a.name === "worker-1")?.status === "blocked");
  expect((store.agents().find((a) => a.name === "worker-1") as AgentSummary).usage?.tokens).toBe(42);

  await sleep(80);
  expect(mock.callsOf("teamStatus").length).toBe(before);

  // A reset still re-fetches everything.
  mock.reset();
  await until(() => mock.callsOf("teamStatus").length > before);
  store.stop();
});

test("(a) applyDelta: deletion drops the task and its leases; no delta means re-fetch", () => {
  const board: Board = {
    tasks: [{ id: "t1", title: "One", status: "running", assignee: "w1" }, { id: "t2", title: "Two", status: "queued" }],
    agents: [{ id: "a1", name: "w1", status: "working", task: "t1", model: "m" }],
    leases: [{ glob: "a/**", holder: "w1", task: "t1" }, { glob: "b/**", holder: null, task: "t2" }],
    approvals: [],
  };
  const ev = (x: Partial<Extract<JgEvent, { type: "ledger" }>>): Extract<JgEvent, { type: "ledger" }> => ({ type: "ledger", family: "task", action: "x", kind: "task.x", ...x });
  expect(applyDelta(board, ev({ task: "t1" }))).toBeNull();
  expect(applyDelta(board, ev({ family: "operator", kind: "operator.call", delta: { task: null } }))).toBeNull();

  const gone = applyDelta(board, ev({ task: "t1", delta: { task: null, leases: [] } }))!;
  expect(gone.tasks.map((t) => t.id)).toEqual(["t2"]);
  expect(gone.leases.map((l) => l.glob)).toEqual(["b/**"]);
  expect(gone.agents[0].task).toBe(null);
  expect(board.tasks).toHaveLength(2); // not mutated

  // The raw data.delta works too (an event decoded without `delta`).
  const agent = applyDelta(board, ev({ family: "agent", kind: "agent.stop", agent: "a1", data: { delta: { agent: { id: "a1", name: "w1", status: "stopped", pane_id: "w1:p2", context_used: null } } } }))!;
  expect(agent.agents[0]).toMatchObject({ status: "stopped", pane: "w1:p2", model: "m", task: "t1" });
  const added = applyDelta(board, ev({ family: "agent", agent: "a9", delta: { agent: { id: "a9", name: "w9", role: "worker" } } }))!;
  expect(added.agents.map((a) => a.id)).toEqual(["a1", "a9"]);
});

test("(b) native pane stream releases its watch slot on every exit path", async () => {
  const fake = (next: (id: number) => Promise<string>, watchMs = 0) => {
    const unwatched: number[] = [];
    const api: PaneWatchApi = {
      paneWatch: async () => (await sleep(watchMs), 7),
      paneNext: (id) => next(id),
      paneUnwatch: (id) => void unwatched.push(id),
    };
    return { api, unwatched };
  };
  const events: PaneStreamEvent["type"][] = [];
  const on = (e: PaneStreamEvent) => void events.push(e.type);

  // A thrown poll: error event, then unwatch.
  const a = fake(async () => {
    throw new Error("connection closed");
  });
  const stopA = nativePaneStream("w1:p1", on, undefined, a.api);
  await until(() => a.unwatched.length === 1);
  expect(events).toEqual(["error"]);
  stopA();
  expect(a.unwatched).toEqual([7]); // once

  // A last event (end) unwatches too.
  const b = fake(async () => JSON.stringify([{ type: "data", text: "x" }, { type: "end" }]));
  nativePaneStream("w1:p1", on, undefined, b.api);
  await until(() => b.unwatched.length === 1);

  // stop() while paneWatch is pending, and stop() mid-poll.
  const c = fake(() => new Promise<string>(() => {}), 30);
  nativePaneStream("w1:p1", on, undefined, c.api)();
  await until(() => c.unwatched.length === 1);
  const d = fake(() => new Promise<string>(() => {}));
  const stopD = nativePaneStream("w1:p1", on, undefined, d.api);
  await sleep(20);
  stopD();
  stopD();
  expect(d.unwatched).toEqual([7]);
});

test("(c) a cancelled pairing that nobody awaits does not reject unhandled; awaiting sees 'cancelled'", async () => {
  // Native: cancel before the host answers.
  const cancelled: number[] = [];
  let answer: ((s: string) => void) | null = null;
  const api: PairApi = {
    pairBegin: () => 3,
    pairPoll: () => new Promise<string>((r) => (answer = r)),
    pairCancel: (id) => void cancelled.push(id),
  };
  const steps: string[] = [];
  const h = nativePair({ ticket: "jgt1x", code: "123456" }, (s) => steps.push(s.step), api);
  await until(() => answer !== null);
  h.cancel();
  h.cancel();
  expect(cancelled).toEqual([3]);
  answer!(JSON.stringify({ steps: [{ step: "connecting" }], done: true, cancelled: true }));
  await sleep(20); // an unhandled rejection would surface here
  expect(steps).toEqual([]);
  let err: unknown = null;
  await h.done.catch((e) => (err = e));
  expect(isPairCancelled(err)).toBe(true);

  // Mock and store: same contract.
  const { store } = await connected();
  const s = store.pairWithProgress({ ticket: "jgt1x", code: "123456" }, () => {});
  s.cancel();
  await sleep(30);
  await expect(s.done).rejects.toThrow("cancelled");
  store.stop();
});

test("(d) the store follows ci.* and notify.* events; the mock emits them", async () => {
  expect(EVENT_KINDS).toContain("ci");
  expect(EVENT_KINDS).toContain("notify");
  const { mock, store } = await connected();
  const kinds: string[] = [];
  store.onEvents((evs) => kinds.push(...evs.map(kindOf)), { replay: false });
  mock.ci("run", { workflow: "test", branch: "main", sha: "abcdef123", conclusion: "failure" });
  mock.notify("worker-1 needs you", "allow?");
  await until(() => kinds.includes("ci.run") && kinds.includes("notify.sent"));
  expect(mock.callsOf("nextEvents").at(-1)![1]).toContain("ci");
  store.stop();
});

test("(e) AgentSummary is exported from the store with the inbox shape", () => {
  const usage: AgentUsage = { input: 1, output: 2, cache_read: 3, cache_write: 4, tokens: 10, cost_usd: null };
  const a: AgentSummary = { id: "a1", name: "w1", pane: "w1:p2", harness: "claude", model: "m", effort: "high", profile: null, focus: null, task: "t1", last_seen: 5, usage };
  expect(a.usage?.tokens).toBe(10);
});

test("(f) host confirms pending before connect are seeded and merged with live events, once", async () => {
  const now = Date.now();
  const data = mockData();
  data.confirms = [
    { id: "c1", tool: "pane_send", why: "shell", pane: "w1:p3", client: "phone", secs: 600, at_ms: now },
    { id: "gone", tool: "tab_close", secs: 1, at_ms: now - 60_000 }, // timed out already
  ];
  const mock = new MockBackend(data);
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.confirms().length > 0);
  expect(store.confirms().map((c) => c.id)).toEqual(["c1"]);
  expect(store.confirms()[0]).toEqual({ id: "c1", tool: "pane_send", why: "shell", pane: "w1:p3", client: "phone", until: now + 600_000 });

  // The same confirm live: no duplicate. A new one appends; resolved removes.
  store.applyEvents([{ type: "host", what: "confirm_pending", raw: { id: "c1", tool: "pane_send", secs: 600, at_ms: now } }]);
  store.applyEvents([{ type: "host", what: "confirm_pending", raw: { id: "c2", tool: "git_commit", at_ms: now } }]);
  expect(store.confirms().map((c) => c.id)).toEqual(["c1", "c2"]);
  store.applyEvents([{ type: "host", what: "confirm_resolved", raw: { id: "c1", outcome: "denied" } }]);
  expect(store.confirms().map((c) => c.id)).toEqual(["c2"]);

  // A re-seed (reset) whose list is older than live events: a confirm resolved or
  // added while it was out wins; one the list no longer has (missed resolve) goes.
  let answer: (v: PendingConfirm[]) => void = () => {};
  mock.pendingConfirms = () => new Promise<PendingConfirm[]>((r) => (answer = r));
  const seeding = store.refreshConfirms();
  store.applyEvents([{ type: "host", what: "confirm_resolved", raw: { id: "c3" } }]);
  store.applyEvents([{ type: "host", what: "confirm_pending", raw: { id: "c4", tool: "pane_keys" } }]);
  answer([{ id: "c3", tool: "pane_send" }, { id: "c5", tool: "session_kill" }]);
  await seeding;
  expect(store.confirms().map((c) => c.id)).toEqual(["c5", "c4"]);

  store.disconnect();
  expect(store.confirms()).toEqual([]);
  store.stop();
});

test("(f) a host without events_history: no confirms seeded, no error shown", async () => {
  const data = mockData();
  data.confirms = [{ id: "c1", tool: "pane_send" }];
  const mock = new MockBackend(data);
  mock.tools = mock.tools.filter((t) => t !== "events_history");
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.tools().length > 0);
  await store.refreshConfirms();
  expect(store.confirms()).toEqual([]);
  // Listed but refused as unsupported (an older host that lists it anyway): quiet too.
  mock.tools = [...mock.tools, "events_history"];
  store.tools.set(mock.tools);
  mock.pendingConfirms = () => Promise.reject(new Error("unsupported: unknown tool: events_history"));
  await store.refreshConfirms();
  expect(store.confirms()).toEqual([]);
  expect(store.lastError()).toBe(null);
  // Live events still work.
  store.applyEvents([{ type: "host", what: "confirm_pending", raw: { id: "live", tool: "pane_send" } }]);
  expect(store.confirms().map((c) => c.id)).toEqual(["live"]);
  store.stop();
});

// --- real-host shape (research-v4 "Lead's own real-host test") ---

async function realHostConnected() {
  const mock = realHostBackend();
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox");
  await until(() => store.online() && store.projects().length > 0 && store.panes().length > 0);
  return { mock, store };
}

test("v6-PERF C5: the open project's snapshot goes first, then the project sweep one at a time; a forced sweep right after joins it", async () => {
  const mock = realHostBackend();
  let inFlight = 0;
  let most = 0;
  const read = mock.teamStatusOf.bind(mock);
  mock.teamStatusOf = async (ref: string) => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await read(ref);
    } finally {
      inFlight -= 1;
    }
  };
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox");
  await until(() => Object.keys(store.projectTeams()).length > 0);
  const order = mock.calls.map(([m]) => m);
  const firstSweep = order.indexOf("teamStatusOf");
  for (const snap of ["projects", "teamStatus", "panes", "agentFeatures"]) {
    const i = order.indexOf(snap);
    expect(i >= 0 && i < firstSweep).toBe(true);
  }
  expect(most).toBe(1);
  // A re-check (FirstRun's focus: refreshAll, then a forced sweep) reads each project once more, not twice.
  const n = mock.callsOf("teamStatusOf").length;
  const running = mock.data.projects.projects.filter((p) => p.running).length;
  await store.refreshAll().then(() => store.refreshProjectTeams(true));
  expect(mock.callsOf("teamStatusOf").length - n).toBeLessThanOrEqual(running);
  store.stop();
});

test("v6-PERF C4: a burst of pane events reads pane_list once; pane.process and pane.closed are patched", async () => {
  const { mock, store } = await connected();
  await new Promise((r) => setTimeout(r, 50));
  const before = mock.callsOf("panes").length;
  store.applyEvents([
    { type: "pane", action: "focused", pane: "w1:p1" },
    { type: "pane", action: "renamed", pane: "w1:p1" },
  ] as never);
  store.applyEvents([{ type: "pane", action: "focused", pane: "w1:p2" } as never]);
  await new Promise((r) => setTimeout(r, 60));
  expect(mock.callsOf("panes").length - before).toBe(1);

  const n = mock.callsOf("panes").length;
  store.applyEvents([
    { type: "pane_change", what: "process", pane: "w1:p1", raw: { state: "exited", pid: 1, name: "bash", cmdline: "bash", exit_code: null } },
    { type: "pane_change", what: "process", pane: "w1:p1", raw: { state: "started", pid: 7, name: "cargo", cmdline: "cargo test" } },
  ]);
  expect(store.panes().find((p) => p.id === "w1:p1")?.process).toEqual({ pid: 7, name: "cargo", cmdline: "cargo test" });
  store.applyEvents([{ type: "pane_change", what: "process", pane: "w1:p1", raw: { state: "exited", pid: 7, name: "cargo", cmdline: "cargo test", exit_code: 0 } }]);
  expect(store.panes().find((p) => p.id === "w1:p1")?.process).toBe(null);
  await new Promise((r) => setTimeout(r, 60));
  expect(mock.callsOf("panes").length).toBe(n);

  // A closed pane leaves the list at once (the debounced re-read follows).
  store.applyEvents([{ type: "pane", action: "closed", pane: "w1:p2" } as never]);
  expect(store.panes().some((p) => p.id === "w1:p2")).toBe(false);
  store.stop();
});

test("real host: connecting with no project open shows no error and no board", async () => {
  const { store } = await realHostConnected();
  await until(() => !store.loading());
  await new Promise((r) => setTimeout(r, 50));
  expect(store.lastError()).toBe(null);
  expect(store.board()).toBe(null);
  store.stop();
});

test("real host: every running project's agents are counted before it is opened (gone ones left out)", async () => {
  const { mock, store } = await realHostConnected();
  await until(() => Object.keys(store.projectTeams()).length > 0);
  expect(store.projectAgentCount("desktop")).toBe(3);
  expect(store.projectAgentCount("core")).toBe(2);
  expect(store.projectAgentCount("research")).toBe(0);
  // Stopped projects are not asked; unknown stays null.
  expect(store.projectAgentCount("demo")).toBe(null);
  expect(mock.callsOf("teamStatusOf").map((c) => c[0])).not.toContain("demo");
  // Throttled: a second read right away does not call the host again.
  const n = mock.callsOf("teamStatusOf").length;
  await store.refreshProjectTeams();
  expect(mock.callsOf("teamStatusOf").length).toBe(n);
  // Opening a project loads its board; the count then comes from it.
  await store.setProject("desktop");
  expect(store.lastError()).toBe(null);
  expect(store.agents()).toHaveLength(4);
  expect(store.projectAgentCount("desktop")).toBe(3);
  store.stop();
});

test("real host: panes map to projects by agent project, then by workspace (paths, not names)", async () => {
  const { store } = await realHostConnected();
  const of = (id: string) => projectOfPane(store.projects(), store.panes().find((p) => p.id === id)!, store.session())?.name;
  // pane.project is the parent dir /home/u/KOKO (itself a project): the agent's project wins.
  expect(of("w5:p2")).toBe("desktop");
  // A shell in w5: two projects claim w5, the latest used (desktop) owns it.
  expect(of("w5:p4")).toBe("desktop");
  expect(of("w1:p3")).toBe("core");
  // lapis is on "w2" too, but in session ign: research owns main's w2.
  expect(of("w2:p1")).toBe("research");
  expect(projectWorkspace(findProject(store.projects(), "lapis"), store.session())).toBe(null);
  expect(findProject(store.projects(), "/home/u/KOKO/desktop/")?.name).toBe("desktop");
  expect(isProjectAmbiguous(new Error("pass project: more than one project (or none) is in scope"))).toBe(true);
  store.stop();
});

test("diffText unwraps a real host's JSON diff reply and passes plain patches through", () => {
  expect(diffText('{"commit":"3fdd017","diff":"diff --git a/x b/x\\n+y\\n"}')).toBe("diff --git a/x b/x\n+y\n");
  expect(diffText("diff --git a/x b/x\n")).toBe("diff --git a/x b/x\n");
  expect(diffText("{not json")).toBe("{not json");
});

test("localJonggrangPath: the local binary's path when one was found, null otherwise (and on mobile)", () => {
  const backend = new MockBackend();
  const store = createStore(backend);
  expect(store.localJonggrangPath()).toBe(null);
  backend.localFound = true;
  expect(store.localJonggrangPath()).toBe("/home/me/.local/bin/jonggrang");
  backend.stdioSupported = false;
  expect(store.localJonggrangPath()).toBe(null);
});

test("statusLoaded: false until the project's first team_status answers, reset on disconnect", async () => {
  const mock = new MockBackend();
  const real = mock.teamStatus.bind(mock);
  let release: (() => void) | null = null;
  mock.teamStatus = () => new Promise((r) => (release = () => r(real())));
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && release !== null);
  // Online, but the board has not answered yet: loading, not an empty team.
  expect(store.statusLoaded()).toBe(false);
  expect(store.board()).toBeNull();
  release!();
  await until(() => store.board() !== null);
  expect(store.statusLoaded()).toBe(true);
  expect(store.statusLoaded("app")).toBe(true);
  expect(store.statusLoaded("other")).toBe(false);
  store.disconnect();
  expect(store.statusLoaded("app")).toBe(false);
  store.stop();
});

test("agentName: a forgotten agent's id shows the name it had, else 'former agent'", async () => {
  const { mock, store } = await connected();
  // Live agents: names pass through, ids resolve.
  expect(store.agentName("worker-1")).toBe("worker-1");
  expect(store.agentName("a2")).toBe("worker-1");
  expect(store.agentName("a77")).toBe("former agent");
  // worker-2 (a3) is forgotten: its tasks keep only its id, the store still knows its name.
  const b = mock.data.board;
  mock.data.board = {
    ...b,
    agents: b.agents.filter((a) => a.id !== "a3"),
    tasks: b.tasks.map((t) => (t.assignee === "worker-2" ? { ...t, assignee: "a3" } : t)),
    // team_status's recent events name an agent the app never saw live.
    events: [{ kind: "agent.added", agent: "a31", data: { name: "worker-9", delta: { agent: { id: "a31", name: "worker-9" } } } }],
  } as Board;
  await store.setProject("app");
  await until(() => !store.agents().some((a) => a.id === "a3"));
  expect(store.agentName("a3")).toBe("worker-2");
  expect(store.agentName("a31")).toBe("worker-9");
  store.stop();
});

test("project scope: a repeated name goes to the host as its root path (else project_ambiguous), the UI keeps the name", async () => {
  const data = mockData();
  const app = data.projects.projects[0];
  // Two checkouts named "app": the host refuses the bare name on every project-scoped call.
  data.projects.projects = [
    { ...app, name: "app", path: "/old/app", running: true, last_used: 100 },
    app,
    { ...app, name: "app", path: "/gone/app", running: false, last_used: 999 },
  ];
  app.running = true;
  app.last_used = 500;
  const mock = new MockBackend(data);
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  // Before the list is known the name goes out as it is; once it is known, the running, most recent root.
  await until(() => store.online() && store.projects().length === 3);
  await until(() => mock.callsOf("setProject").some((c) => c[0] === app.path));
  expect(store.currentProject()).toBe("app");
  await store.setProject("app");
  expect(mock.callsOf("setProject").at(-1)).toEqual([app.path]);
  expect(store.currentProject()).toBe("app");
  // A root is passed as it is; an unknown name too.
  await store.setProject("/old/app");
  expect(mock.callsOf("setProject").at(-1)).toEqual(["/old/app"]);
  await store.setProject("elsewhere");
  expect(mock.callsOf("setProject").at(-1)).toEqual(["elsewhere"]);
  // The connection echoing the resolved root does not rename the open project.
  await store.setProject("app");
  await new Promise((r) => setTimeout(r, 100));
  expect(store.currentProject()).toBe("app");
  store.stop();
});

const DESKTOP = "/home/u/KOKO/desktop";
const LAPIS = "/home/u/IGN/lapis";

async function twoSessions(project: string, kind?: "iroh") {
  const mock = new TwoSessionHost();
  if (kind) mock.data.machines = [{ ...mock.data.machines[0], transport: kind, kind, target: null, store: "jonggrang" }];
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", project);
  await until(() => store.online() && store.projects().length === 2 && store.board() !== null);
  return { mock, store };
}

const paneProjects = (panes: { agent?: { project?: string | null } | null }[]) => panes.map((p) => p.agent?.project ?? "");

test("session follow: opening a project of another session moves an ssh connection there, with no other project's panes meanwhile", async () => {
  const { mock, store } = await twoSessions(DESKTOP);
  await until(() => store.panes().length === 1);
  expect(paneProjects(store.panes())).toEqual([DESKTOP]);
  expect(store.session()).toBe("main");
  expect(store.projectSession()).toBe(null);
  expect(store.canFollowSession()).toBe(true);
  expect(mock.callsOf("followMachineSession")).toHaveLength(0);

  // Watch every pane list the UI could draw while the project and session change.
  const seen: string[][] = [];
  const spy = setInterval(() => seen.push(paneProjects(store.panes())), 2);
  await store.setProject(LAPIS);
  expect(store.currentProject()).toBe("lapis");
  expect(store.projectRoot()).toBe(LAPIS);
  expect(mock.callsOf("followMachineSession")).toEqual([["devbox", "ign"]]);
  await until(() => store.session() === "ign" && store.switching() === null && store.panes().length === 1);
  clearInterval(spy);
  expect(paneProjects(store.panes())).toEqual([LAPIS]);
  expect(store.workspaces()[0].label).toBe("jonggrang:lapis");
  expect(store.projectSession()).toBe(null);
  // From the pick on: empty until the new session's list, never desktop's lead (same id `w1:p1`).
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.some((s) => s.includes(DESKTOP))).toBe(false);
  expect(store.agents().map((a) => a.project)).toEqual([LAPIS]);

  // And back: desktop runs in main.
  await store.setProject(DESKTOP);
  expect(mock.callsOf("followMachineSession").at(-1)).toEqual(["devbox", "main"]);
  await until(() => store.session() === "main" && store.switching() === null && store.panes().length === 1);
  expect(paneProjects(store.panes())).toEqual([DESKTOP]);
  expect(store.lastError()).toBe(null);
  store.stop();
});

test("session follow: a relaunch into a project of another session follows it once the list is known", async () => {
  const { mock, store } = await twoSessions("lapis");
  await until(() => store.session() === "ign" && store.switching() === null && store.panes().length === 1);
  expect(mock.callsOf("followMachineSession")).toEqual([["devbox", "ign"]]);
  expect(paneProjects(store.panes())).toEqual([LAPIS]);
  expect(store.projectRoot()).toBe(LAPIS);
  store.stop();
});

test("session follow: a project in the connection's session changes nothing", async () => {
  const { mock, store } = await twoSessions(DESKTOP);
  await store.setProject("desktop");
  await new Promise((r) => setTimeout(r, 100));
  expect(mock.callsOf("followMachineSession")).toHaveLength(0);
  expect(store.switching()).toBe(null);
  expect(paneProjects(store.panes())).toEqual([DESKTOP]);
  store.stop();
});

test("session follow: an iroh connection cannot move; the store reports the project's session instead", async () => {
  const { mock, store } = await twoSessions(DESKTOP, "iroh");
  await until(() => store.panes().length === 1);
  await store.setProject(LAPIS);
  await new Promise((r) => setTimeout(r, 100));
  expect(store.canFollowSession()).toBe(false);
  expect(store.projectSession()).toBe("ign");
  expect(mock.callsOf("followMachineSession")).toHaveLength(0);
  expect(store.session()).toBe("main");
  store.stop();
});

test("session follow: a refused switch is reported, not retried on its own; followSession retries", async () => {
  const { mock, store } = await twoSessions(DESKTOP);
  await until(() => store.panes().length === 1);
  mock.failures.followMachineSession = "ssh: connection refused";
  await store.setProject(LAPIS);
  // An automatic follow is background work: a quiet status (Machines page), never a toast.
  await until(() => store.backgroundError() !== null);
  expect(store.backgroundError()!.text).toContain("connection refused");
  expect(store.lastError()).toBe(null);
  expect(store.switching()).toBe(null);
  expect(store.projectSession()).toBe("ign");
  await store.refreshAll();
  expect(mock.callsOf("followMachineSession")).toHaveLength(1);
  delete mock.failures.followMachineSession;
  await store.followSession();
  await until(() => store.session() === "ign" && store.switching() === null && store.panes().length === 1);
  expect(paneProjects(store.panes())).toEqual([LAPIS]);
  store.stop();
});

test("session follow never writes the saved machine; the Machine page's choice does", async () => {
  const { mock, store } = await twoSessions(DESKTOP);
  await until(() => store.panes().length === 1);
  await store.setProject(LAPIS);
  await until(() => store.session() === "ign" && store.switching() === null);
  expect(mock.callsOf("setMachineSession")).toHaveLength(0);
  expect(mock.data.machines[0].session).toBe(null);
  expect(store.machines()[0].session).toBe(null);
  // The banner's Switch is transient too.
  await store.setProject(DESKTOP);
  await until(() => store.session() === "main" && store.switching() === null);
  expect(mock.data.machines[0].session).toBe(null);
  // Only the explicit choice saves a session.
  await store.setMachineSession("devbox", "ign");
  expect(mock.data.machines[0].session).toBe("ign");
  store.stop();
});

test("opening projects never writes the saved machine: relaunch, switches and a fresh connect (latency-052)", async () => {
  const mock = new TwoSessionHost();
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  // A relaunch straight into a project of another session follows it for this run only.
  await store.connect("devbox", LAPIS);
  await until(() => store.session() === "ign" && store.switching() === null && store.online());
  await store.setProject(DESKTOP);
  await until(() => store.session() === "main" && store.switching() === null);
  await store.setProject(LAPIS);
  await until(() => store.session() === "ign" && store.switching() === null);
  expect(mock.callsOf("followMachineSession").length).toBeGreaterThan(0);
  expect(mock.callsOf("setMachineSession")).toHaveLength(0);
  expect(mock.data.machines[0].session).toBe(null);
  expect(store.machines()[0].session).toBe(null);
  store.stop();
  // The next launch dials the saved entry, which still has no session.
  const next = createStore(mock, { ...FAST, switchCheckMs: 50 });
  next.start();
  await until(() => next.machines().length === 1);
  expect(next.machines()[0].session).toBe(null);
  next.stop();
});

test("0.51 host: a stopped connection session (a stale saved one) is left for the project's session", async () => {
  const mock = new TwoSessionHost(true);
  mock.sessionList = [
    { name: "main", running: false, default: true },
    { name: "ign", running: true, default: false },
  ];
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", LAPIS);
  await until(() => store.session() === "ign" && store.switching() === null && store.online());
  expect(mock.callsOf("followMachineSession")).toEqual([["devbox", "ign"]]);
  expect(mock.callsOf("setMachineSession")).toHaveLength(0);
  expect(mock.data.machines[0].session).toBe(null);
  store.stop();
});

test("0.51 host: a running connection session is never switched", async () => {
  const mock = new TwoSessionHost(true);
  mock.sessionList = [
    { name: "main", running: true, default: true },
    { name: "ign", running: true, default: false },
  ];
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", LAPIS);
  await until(() => store.online() && store.panes().length === 2);
  await until(() => mock.callsOf("sessions").length > 0);
  await new Promise((r) => setTimeout(r, 100));
  expect(mock.callsOf("followMachineSession")).toHaveLength(0);
  expect(store.session()).toBe("main");
  store.stop();
});

test("a team that isn't running: app wording, and the failed action can run again", async () => {
  const mock = new MockBackend(mockData());
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online());
  mock.failures.paneKeys = "[failed] agent_interrupt: candi is not running (no socket at sessions/v5w5shots)";
  await expect(store.paneKeys("w1:p1", ["esc"])).rejects.toThrow();
  expect(errorText(store.lastError())).toBe(`${TEAM_NOT_RUNNING}. Start it on the host, then retry.`);
  expect(isTeamNotRunning(store.lastError())).toBe(true);
  expect(store.lastRetry()).not.toBe(null);
  delete mock.failures.paneKeys;
  const before = mock.callsOf("paneKeys").length;
  await store.lastRetry()!();
  expect(mock.callsOf("paneKeys").length).toBe(before + 1);
  store.clearError();
  expect(store.lastRetry()).toBe(null);
  expect(isTeamNotRunning("project lapis is not running in a candi session")).toBe(true);
  expect(isTeamNotRunning("agent worker-1 has no pane (gone or not started)")).toBe(true);
  expect(isTeamNotRunning("[refused] read-only pane")).toBe(false);
  store.stop();
});

test("project pick by root: a repeated name opens the folder picked, shown by its name", async () => {
  const data = mockData();
  const app = data.projects.projects[0];
  data.projects.projects = [{ ...app, name: "app", path: "/old/app", running: true, last_used: 100 }, { ...app, running: true, last_used: 500 }];
  const mock = new MockBackend(data);
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "/old/app");
  await until(() => store.online() && store.projects().length === 2);
  expect(mock.callsOf("connect")[0]).toEqual(["devbox", "/old/app"]);
  expect(store.currentProject()).toBe("app");
  expect(store.projectRoot()).toBe("/old/app");
  // The name alone goes to the most recent root; picking the root again keeps it.
  await store.setProject("app");
  expect(store.projectRoot()).toBe(app.path);
  await store.setProject("/old/app");
  expect(mock.callsOf("setProject").at(-1)).toEqual(["/old/app"]);
  expect(store.projectRoot()).toBe("/old/app");
  store.stop();
});

test("0.51 host: one connection serves every session's project, panes keyed by qualified id, no session switch", async () => {
  const mock = new TwoSessionHost(true);
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", DESKTOP);
  await until(() => store.online() && store.projects().length === 2 && store.panes().length === 2);
  expect(store.panes().map((p) => p.id)).toEqual(["main/w1:p1", "ign/w1:p1"]);
  expect(store.paneSessions()).toBe(true);
  await until(() => store.agentView("lead")?.pane === "main/w1:p1");
  await store.setProject(LAPIS);
  await until(() => store.agents().some((a) => a.project === LAPIS));
  await until(() => store.agentView("lead")?.pane === "ign/w1:p1");
  expect(store.projectSession()).toBe(null);
  expect(mock.callsOf("setMachineSession")).toHaveLength(0);
  expect(mock.callsOf("followMachineSession")).toHaveLength(0);
  expect(store.session()).toBe("main");
  // The own session's bare event ids are qualified.
  store.applyEvents([{ type: "pane_change", what: "title", pane: "w1:p1", raw: { title: "renamed" } }]);
  expect(store.panes().find((p) => p.id === "main/w1:p1")!.title).toBe("renamed");
  expect(store.panes().find((p) => p.id === "ign/w1:p1")!.title).not.toBe("renamed");
  store.stop();
});

test("0.51 host: layouts name panes by the store's qualified ids (tabs, splits, focus, zoom)", async () => {
  const mock = new TwoSessionHost(true);
  const main = mock.bySession.main.panes;
  main.push({ ...main[0], id: "w1:p2", title: "shell", focused: false, kind: "shell", agent: null });
  mock.data.tabs = [{ id: "w1:t1", workspace: "w1", label: "team", focused: true, panes: 2 }];
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", DESKTOP);
  await until(() => store.online() && store.panes().length === 3);
  const l = await store.loadLayout("w1:t1");
  expect(l!.panes).toEqual(["main/w1:p1", "main/w1:p2"]);
  expect(l!.focused_pane).toBe("main/w1:p1");
  const leaves = (n: { pane?: string | null; children?: unknown[] }): string[] =>
    n.pane ? [n.pane] : (n.children ?? []).flatMap((c) => leaves(c as never));
  expect(leaves(l!.root)).toEqual(["main/w1:p1", "main/w1:p2"]);
  // Every layout pane is one of the store's panes.
  const ids = new Set(store.panes().map((p) => p.id));
  expect(l!.panes.every((id) => ids.has(id))).toBe(true);
  expect(store.layouts()["w1:t1"].panes).toEqual(["main/w1:p1", "main/w1:p2"]);
  // Zoom survives qualifying, and a resize answer is qualified too.
  mock.layouts["w1:t1"].zoomed = "w1:p2";
  expect((await store.loadLayout("w1:t1"))!.zoomed).toBe("main/w1:p2");
  const r = await store.splitResize("main/w1:p2", 0.3);
  expect(r.panes).toEqual(["main/w1:p1", "main/w1:p2"]);
  expect(store.layouts()["w1:t1"].zoomed).toBe("main/w1:p2");
  // A layout stored before the host was known as 0.51 is re-qualified on the next pane list.
  store.layouts.set({ "w1:t1": { ...mock.layouts["w1:t1"], panes: ["w1:p1", "w1:p2"], focused_pane: "w1:p2" } });
  store.applyEvents([{ type: "pane", action: "created", pane: "w1:p2" } as never]);
  await until(() => store.layouts()["w1:t1"].panes.every((id) => id.startsWith("main/")));
  expect(store.layouts()["w1:t1"].focused_pane).toMatch(/^main\//);
  store.stop();
});

test("New shell: a whole tab (tab_create in the project's workspace) when the project is in the own session; pane_close drops it", async () => {
  const { mock, store } = await connected();
  const root = store.projects().find((p) => p.name === "app")!.path;
  const id = await store.newShell();
  // Checked on a real host: splitting the focused pane again and again left a ~30-column shell.
  expect(mock.callsOf("tabCreate")[0].slice(0, 3)).toEqual(["shell", root, "w1"]);
  expect(mock.callsOf("tabCreate")[0][4]).toBe("shell 1");
  expect(mock.callsOf("paneSplit")).toHaveLength(0);
  expect(id).not.toBeNull();
  expect(store.panes().some((p) => p.id === id)).toBe(true);
  expect(store.projectPanes().some((p) => p.id === id)).toBe(true);

  await store.paneClose(id!);
  expect(mock.callsOf("paneClose")[0]).toEqual([id]);
  expect(store.panes().some((p) => p.id === id)).toBe(false);

  // A host without tab_create: pane_split, stacked under a pane of the project (keeps its width).
  mock.tools = mock.tools.filter((t) => t !== "tab_create");
  await store.refreshHost();
  await until(() => !store.supports("tab_create"));
  const id2 = await store.newShell();
  const [from, cwd, dir, name] = mock.callsOf("paneSplit")[0] as [string, string, string, string];
  expect(cwd).toBe(root);
  // The closed "shell 1" is gone from the list: its number comes back.
  expect(name).toBe("shell 1");
  expect(dir).toBe("down");
  expect(store.panes().find((p) => p.id === from)?.kind).not.toBe("board");
  expect(store.panes().some((p) => p.id === id2)).toBe(true);
  store.stop();
});

test("New shell for a project in another candi session: pane_split of its widest pane, down", async () => {
  const { mock, store } = await connected();
  const remote = (id: string, tab: string, name: string, focused: boolean) => ({
    id: `remote/${id}`,
    session: "remote",
    qualified_id: `remote/${id}`,
    workspace: "w1",
    tab,
    title: name,
    focused,
    kind: "agent",
    project: "app",
    agent: { name, role: "worker", status: "idle", project: "app" },
  });
  // Two panes side by side in t1 (the focused one among them), one alone in t2.
  mock.data.panes = [remote("w1:p1", "w1:t1", "lead", true), remote("w1:p2", "w1:t1", "worker-1", false), remote("w1:p3", "w1:t2", "worker-2", false)];
  store.applyEvents([{ type: "pane", action: "created", pane: "remote/w1:p3" } as never]);
  await until(() => store.panes().every((p) => p.session === "remote"));
  const id = await store.newShell();
  expect(mock.callsOf("tabCreate")).toHaveLength(0);
  // 0.54: titled "shell N" (the bridge drops it for older hosts).
  expect(mock.callsOf("paneSplit")[0]).toEqual(["remote/w1:p3", store.projects()[0].path, "down", "shell 1"]);
  expect(id).toMatch(/^remote\//);
  store.stop();
});

test("New shell on a 0.51 host: candi's pane_info / tab_created replies give the qualified id, and the shell opens", async () => {
  const mock = new TwoSessionHost(true);
  const main = mock.bySession.main.panes;
  const shellPane = (id: string, tab: string) => ({ ...main[0], id, tab, title: "shell", focused: false, kind: "shell" as const, agent: null });
  // The host's replies, trimmed from jg-runtime fixtures pane_split.json / tab_create.json: bare ids.
  mock.paneSplit = async (pane: string, cwd?: string) => {
    mock.calls.push(["paneSplit", [pane, cwd]]);
    main.push(shellPane("w1:p2", "w1:t1"));
    return { type: "pane_info", pane: { pane_id: "w1:p2", tab_id: "w1:t1", workspace_id: "w1", cwd, agent_status: "unknown" } };
  };
  mock.tabCreate = async (label?: string, cwd?: string) => {
    mock.calls.push(["tabCreate", [label, cwd]]);
    main.push(shellPane("w1:p3", "w1:t2"));
    return {
      type: "tab_created",
      root_pane: { pane_id: "w1:p3", tab_id: "w1:t2", workspace_id: "w1", cwd, agent_status: "unknown" },
      tab: { tab_id: "w1:t2", workspace_id: "w1", label, pane_count: 1 },
    };
  };
  const store = createStore(mock, { ...FAST, switchCheckMs: 50 });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", DESKTOP);
  await until(() => store.online() && store.panes().length === 2 && store.supports("pane_split"));
  const opened: NavItem[] = [];
  const shell = { open: (item: NavItem) => opened.push(item) } as unknown as ShellApi;

  // The project runs in the own session: tab_create, whose root_pane is the new shell.
  await openNewShell({ store, shell });
  expect(mock.callsOf("tabCreate")[0]).toEqual(["shell", DESKTOP]);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatchObject({ kind: "agent", pane: "main/w1:p3", name: "shell 1" });
  expect(store.panes().some((p) => p.id === "main/w1:p3")).toBe(true);

  // Without tab_create: pane_split from the project's pane (a bare id in the reply, qualified here).
  mock.tools = mock.tools.filter((t) => t !== "tab_create");
  await store.refreshHost();
  await until(() => !store.supports("tab_create"));
  await openNewShell({ store, shell });
  expect(mock.callsOf("paneSplit")[0]).toEqual(["main/w1:p1", DESKTOP]);
  expect(opened.at(-1)).toMatchObject({ kind: "agent", pane: "main/w1:p2" });
  expect(store.panes().some((p) => p.id === "main/w1:p2")).toBe(true);
  store.stop();
});

test("A candi-confirm refusal the view explains raises no error toast; other errors still do", async () => {
  const { mock, store } = await connected();
  const pane = store.panes()[0].id;
  mock.failures.paneSend = "[confirm_nobody] pane_send denied: nobody attached to confirm (no candi client is attached to the operator's session)";
  await store.paneSend(pane, "l", false, { refusalShown: true }).catch(() => undefined);
  expect(store.lastError()).toBeNull();
  mock.failures.paneKeys = "[confirm_timeout] pane_keys denied: timed out after 120s waiting for the user's confirm in candi";
  await store.paneKeys(pane, ["ctrl+c"], { refusalShown: true }).catch(() => undefined);
  expect(store.lastError()).toBeNull();
  // A caller that does not show it (the composer): the toast stays.
  await store.paneSend(pane, "l", false).catch(() => undefined);
  expect(store.lastError()).toContain("nobody attached");
  store.clearError();
  // Shown or not, another error is still a toast.
  mock.failures.paneSend = "[failed] pane_send: the pane is gone";
  await store.paneSend(pane, "l", false, { refusalShown: true }).catch(() => undefined);
  expect(store.lastError()).toContain("the pane is gone");
  store.clearError();
  // Close shell: the dialog explains a refusal, so no toast either.
  mock.failures.paneClose = "[confirm_nobody] pane_close denied: nobody attached to confirm";
  await store.paneClose(pane).catch(() => undefined);
  expect(store.lastError()).toBeNull();
  store.stop();
});

test("events_history goes out with the project's root, never its name (connect by name)", async () => {
  const mock = new MockBackend();
  mock.data.taskLedger = [{ task: "login-form", claimed_at: 1, claimed_by: "a2", done_at: null, commit: null }];
  const scopes: (string | null | undefined)[] = [];
  const ledger = mock.taskLedger.bind(mock);
  mock.taskLedger = () => {
    scopes.push(mock.connState().project);
    return ledger();
  };
  // As on the real host: the project list comes after the first team_status.
  const list = mock.projects.bind(mock);
  mock.projects = async () => {
    await new Promise((r) => setTimeout(r, 150));
    return list();
  };
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && scopes.length > 0);
  await until(() => "login-form" in store.taskLedger());
  expect(scopes.length).toBeGreaterThan(0);
  expect(scopes.every((s) => s === "/home/me/code/app")).toBe(true);
  store.stop();
});

test("Close shell refused on the host (confirm_nobody): rejects in app wording, the pane stays", async () => {
  const { mock, store } = await connected();
  const id = (await store.newShell())!;
  mock.failures.paneClose =
    "[confirm_nobody] pane_close denied: nobody attached to confirm (no candi client is attached to the operator's session)";
  const err = await store.paneClose(id).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).not.toBeNull();
  expect(errorText(err)).toContain("Nobody on the host to confirm");
  expect(errorText(err)).not.toContain("[confirm_nobody]");
  expect(store.panes().some((p) => p.id === id)).toBe(true);
  await new Promise((r) => setTimeout(r, 60));
  expect(store.panes().some((p) => p.id === id)).toBe(true);
  delete mock.failures.paneClose;
  await store.paneClose(id);
  expect(store.panes().some((p) => p.id === id)).toBe(false);
  store.stop();
});

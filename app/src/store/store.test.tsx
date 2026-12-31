// The client store over the mock backend: connect, snapshots, the event
// loop (ledger → team re-fetch, candi → slice re-fetch, reset → all), the
// pane poller, the unread set and read-only mode. Plus the native module
// surface the store relies on.
import { Jg } from "jonggrang-native";
import { expect, test } from "nsh/test";
import { createStore, MockBackend, kindOf } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20 };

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

test("ledger events re-fetch the board; actions update it", async () => {
  const { mock, store } = await connected();
  const before = mock.callsOf("teamStatus").length;
  await store.reviewApprove("api-auth");
  await until(() => store.tasks().find((t) => t.id === "api-auth")?.status === "done");
  expect(mock.callsOf("teamStatus").length).toBeGreaterThan(before);
  expect(store.reviews()).toHaveLength(0);
  expect(store.pending()).toHaveLength(0);

  await store.taskAdd({ id: "new-one", title: "New one" });
  await until(() => store.tasks().some((t) => t.id === "new-one"));
  store.stop();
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

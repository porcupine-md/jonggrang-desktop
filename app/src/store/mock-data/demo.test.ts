// The demo host (JG_MOCK=1): believable data, panes that grow, statuses that
// change with events, and permission prompts that answer to y / esc.
import { expect, test } from "nsh/test";
import { createStore, demoData, MockBackend, type JgEvent } from "../index";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 20 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const lineCount = (t: string) => t.split("\n").length;

test("demo data covers every status with long scrollback", () => {
  const d = demoData();
  expect(d.machines).toHaveLength(3);
  expect(d.machines.map((m) => m.transport)).toEqual(["iroh", "lite", "ssh"]);
  expect(d.projects.projects).toHaveLength(2);
  expect(d.board.agents.length).toBeGreaterThanOrEqual(5);
  const roles = d.board.agents.map((a) => a.role);
  for (const r of ["lead", "worker", "reviewer"]) expect(roles).toContain(r);
  const paneStatuses = d.panes.map((p) => p.agent?.status).filter(Boolean);
  for (const s of ["working", "blocked", "done", "idle", "error"]) expect(paneStatuses).toContain(s);
  expect(d.panes.filter((p) => p.kind === "shell")).toHaveLength(2);
  const taskStatuses = Object.values(d.tasks).map((t) => t.status);
  for (const s of ["queued", "claimed", "running", "waiting", "review", "approval", "blocked", "done", "cancelled"]) {
    expect(taskStatuses).toContain(s);
  }
  expect(d.board.leases.length).toBeGreaterThan(2);
  for (const p of d.panes) {
    const n = lineCount(d.paneText[p.id]);
    if (n < 60 || n > 200) throw new Error(`${p.id} has ${n} lines`);
  }
  expect(d.paneText["w1:p3"]).toContain("(y/n)");
});

test("demo serves diffs, files, memory and a report", async () => {
  const m = new MockBackend(demoData());
  expect(await m.diff()).toContain("diff --git a/src/login/Form.tsx");
  expect(await m.diff("api-auth")).toContain("crates/auth/src/token.rs");
  expect(await m.filesRead("README.md")).toContain("# app");
  const hits = (await m.memorySearch("keychain")) as { id: string }[];
  expect(hits.length).toBeGreaterThan(0);
  expect(((await m.memoryGet(hits[0].id)) as { id: string }).id).toBe(hits[0].id);
  expect(((await m.report()) as { tasks: unknown[] }).tasks.length).toBeGreaterThan(0);
});

test("live clock grows panes and emits status events", async () => {
  const m = MockBackend.demo(10);
  const store = createStore(m, FAST);
  store.start();
  // devbox, mac-mini, build-server (ssh) and the built-in "This computer".
  await until(() => store.machines().length === 4);
  expect(store.machines()[0].store).toBe("builtin");
  await store.connect("devbox", "app");
  await until(() => store.online() && store.panes().length > 0);
  const before = (await m.paneRead("w1:p7")).length;
  const seen: JgEvent[] = [];
  let cursor: string | null = "0";
  await until(() => m.data.paneText["w1:p7"].length > before);
  const b = await m.nextEvents(cursor, ["pane"], 1);
  cursor = b.cursor;
  seen.push(...b.events);
  expect(seen.some((e) => e.type === "agent_status" && e.pane === "w1:p4" && e.status === "done")).toBe(true);
  await until(() => store.unread().includes("w1:p4"));
  // Reading the last N lines, as the store does.
  expect(lineCount(await m.paneRead("w1:p2", 10))).toBe(11);
  store.stop();
  m.stopLiveClock();
});

test("a permission prompt answers to y and to esc", async () => {
  const m = new MockBackend(demoData());
  m.setConn({ state: "online", machine: "devbox", project: "app" });
  await m.paneKeys("w1:p3", ["y"]);
  expect(m.data.panes.find((p) => p.id === "w1:p3")?.agent?.status).toBe("working");
  expect(m.data.board.agents.find((a) => a.name === "worker-2")?.status).toBe("working");
  expect(m.data.paneText["w1:p3"]).toContain("All session tests pass");
  // A second y does nothing: the prompt is gone.
  const len = m.data.paneText["w1:p3"].length;
  await m.paneKeys("w1:p3", ["y"]);
  expect(m.data.paneText["w1:p3"].length).toBe(len);

  const m2 = new MockBackend(demoData());
  await m2.paneKeys("w1:p3", ["esc"]);
  expect(m2.data.paneText["w1:p3"]).toContain("User rejected the command");
});

test("switching project shows that project's board", async () => {
  const m = new MockBackend(demoData());
  await m.connect("devbox", "api");
  expect(m.data.board.agents.map((a) => a.name)).toEqual(["api-worker"]);
  m.setProject("app");
  expect(m.data.board.agents.map((a) => a.name)).toContain("reviewer");
});

// The pane controller on SDK 0.53: a shell the app opened takes raw typing (pane_write, one call
// per burst, the emulator's own query answers left out) and follows the view's grid (pane_resize,
// debounced, once per size); a 0.52 host keeps parsed typing (pane_send / pane_keys) and no resize.
import { expect, test } from "nsh/test";
import { createStore, MockBackend } from "../../store";
import { createPaneController, RESIZE_SETTLE_MS, WRITE_FLUSH_MS } from "./controller";
import { rawTerminalData } from "./model";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20, paneRefreshMs: 10 };
const MODEL = { quietMs: 30, tickMs: 20, recheckMs: 60, workingWindowMs: 300, notify: () => undefined, setBadge: () => undefined };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await sleep(10);
  }
}

async function shell(mock: MockBackend) {
  const store = createStore(mock, { ...FAST, model: MODEL });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.agentFeatures() !== null);
  const id = (await store.newShell())!;
  await until(() => store.panes().some((p) => p.id === id));
  const title = store.panes().find((p) => p.id === id)!.title ?? "";
  const c = createPaneController(store, () => ({ kind: "agent", name: title, pane: id }));
  await until(() => c.pane()?.id === id);
  return { store, c, id };
}

test("rawTerminalData: typed bytes as is; the emulator's query answers dropped", () => {
  expect(rawTerminalData("echo hi\r")).toBe("echo hi\r");
  expect(rawTerminalData("\x1b[A")).toBe("\x1b[A");
  expect(rawTerminalData("\x1b")).toBe("\x1b");
  // Cursor position report and device attributes are the host pane's to answer.
  expect(rawTerminalData("a\x1b[12;5Rb")).toBe("ab");
  expect(rawTerminalData("\x1b[?1;2c")).toBe("");
});

test("0.53 owned shell: a burst of keys is one raw pane_write; the output comes back", async () => {
  const mock = MockBackend.v53();
  const { store, c, id } = await shell(mock);
  expect(store.canWrite()).toBe(true);
  expect(c.owned()).toBe(true);
  for (const ch of "echo hi") c.onData(ch);
  c.onData("\r");
  await until(() => mock.callsOf("paneWrite").length >= 1);
  await sleep(WRITE_FLUSH_MS * 3);
  expect(mock.callsOf("paneWrite")).toEqual([[id, "echo hi\r"]]);
  expect(mock.callsOf("paneSend").length + mock.callsOf("paneKeys").length).toBe(0);
  await until(() => (mock.data.paneText[id] ?? "").includes("hi\n$ "));
  // An arrow key goes out as its escape sequence, not a key name.
  c.onData("\x1b[A");
  await until(() => mock.callsOf("paneWrite").length === 2);
  expect(mock.callsOf("paneWrite").at(-1)).toEqual([id, "\x1b[A"]);
  expect(store.lastError()).toBe(null);
  c.dispose();
  store.stop();
});

test("0.53 owned shell: the view's grid resizes it once it settles, once per size", async () => {
  const mock = MockBackend.v53();
  const { store, c, id } = await shell(mock);
  c.fit(80, 20);
  c.fit(100, 30);
  await sleep(RESIZE_SETTLE_MS / 2);
  expect(mock.paneSizes[id]).toBe(undefined);
  await until(() => mock.paneSizes[id] !== undefined);
  expect(mock.paneSizes[id]).toEqual({ cols: 100, rows: 30 });
  expect(mock.callsOf("paneResize").length).toBe(1);
  // The same grid again sends nothing.
  c.fit(100, 30);
  await sleep(RESIZE_SETTLE_MS * 2);
  expect(mock.callsOf("paneResize").length).toBe(1);
  c.fit(120, 40);
  await until(() => mock.paneSizes[id]?.cols === 120);
  expect(mock.paneSizes[id]).toEqual({ cols: 120, rows: 40 });
  c.dispose();
  store.stop();
});

test("0.52 shell: typing is parsed into pane_send / pane_keys; no pane_write, no resize", async () => {
  const mock = MockBackend.v52();
  const { store, c, id } = await shell(mock);
  expect(store.canWrite()).toBe(false);
  expect(c.owned()).toBe(false);
  c.onData("ls");
  c.onData("\r");
  await until(() => mock.callsOf("paneSend").length + mock.callsOf("paneKeys").length >= 1, 4000);
  expect(mock.callsOf("paneWrite").length).toBe(0);
  c.fit(100, 30);
  await sleep(RESIZE_SETTLE_MS * 2);
  expect(mock.callsOf("paneResize").length).toBe(0);
  expect(mock.paneSizes[id]).toBe(undefined);
  c.dispose();
  store.stop();
});

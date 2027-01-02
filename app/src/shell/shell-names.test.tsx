// Shell names in the sidebar / Shells list (shellName, shellSubtitle) over the mock store: on a
// 0.54 host a named shell's pane_list `title` is its name, so the row's second line must not
// repeat it (each shell showed twice); the name is candi's label, so it survives an earlier shell
// closing; a 0.53 host (no `name`, title = terminal title) keeps the positional "shell N".
import { expect, test } from "nsh/test";
import { createStore, MockBackend } from "../store";
import { shellName, shellSubtitle } from "../screens/overlays";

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
async function open(mock: MockBackend) {
  const store = createStore(mock, { ...FAST, model: MODEL });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.agentFeatures() !== null);
  return store;
}

test("0.54 shells: named by their candi label, folder as the second line; the label outlives an earlier close", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  const a = (await store.newShell())!;
  const b = (await store.newShell())!;
  await until(() => store.panes().some((p) => p.id === b));
  const pane = (id: string) => store.panes().find((p) => p.id === id)!;
  expect([shellName(store, a), shellName(store, b)]).toEqual(["shell 1", "shell 2"]);
  // pane_list title is the name: not repeated beside it.
  expect(pane(b).title).toBe("shell 2");
  expect(shellSubtitle(pane(b))).toBe(pane(b).cwd ?? null);
  expect(shellSubtitle(pane(b))).not.toBe("shell 2");
  await store.paneClose(a);
  await until(() => !store.panes().some((p) => p.id === a));
  // candi still calls it "shell 2"; so does the app (no renumbering to "shell 1").
  expect(shellName(store, b)).toBe("shell 2");
  store.stop();
});

test("0.53 shells: no name, the terminal title is the second line, positional shell N", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  const a = (await store.newShell())!;
  const b = (await store.newShell())!;
  // As a 0.53 host answers: no name, the program's terminal title.
  for (const p of mock.data.panes) if (p.id === a || p.id === b) Object.assign(p, { name: undefined, title: "me@devbox: ~/code/app" });
  mock.emit({ type: "pane", action: "renamed", pane: b, tab: "w1:t1", workspace: "w1" });
  const pane = (id: string) => store.panes().find((p) => p.id === id)!;
  await until(() => pane(a)?.name == null && pane(b)?.name == null);
  expect([shellName(store, a), shellName(store, b)]).toEqual(["shell 1", "shell 2"]);
  expect(shellSubtitle(pane(a))).toBe("me@devbox: ~/code/app");
  store.stop();
});

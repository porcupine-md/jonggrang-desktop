// SDK 0.53 on the store: the interactive terminal (pane_open_shell opens a shell this connection
// owns; pane_write / pane_resize), the `ping` latency check, and agent state trusted as the host
// reports it (idle soon after an interrupt, working while a tool call is in flight, stacked
// prompts as `pending`), with the older-host (0.52) path of each checked too.
import { expect, test } from "nsh/test";
import { createStore, MockBackend, type AgentSummary } from "./index";
import { busyOf } from "./agentModel";
import { nextShellName } from "./scope";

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

async function open(mock: MockBackend, extra: Record<string, unknown> = {}) {
  const store = createStore(mock, { ...FAST, model: MODEL, ...extra });
  store.start();
  await until(() => store.machines().length === 1);
  await store.connect("devbox", "app");
  await until(() => store.online() && store.board() !== null && store.agentFeatures() !== null);
  return store;
}

test("0.53 features: shell, ping and v053 on a 0.53 host; a 0.52 host names none of them", async () => {
  const s53 = await open(MockBackend.v53());
  expect([s53.agentFeatures()?.shell, s53.agentFeatures()?.ping, s53.agentFeatures()?.v053]).toEqual([true, true, true]);
  expect(s53.canWrite()).toBe(true);
  s53.stop();
  const s52 = await open(MockBackend.v52());
  expect(s52.agentFeatures()?.shell ?? false).toBe(false);
  expect(s52.agentFeatures()?.v053 ?? false).toBe(false);
  expect(s52.canWrite()).toBe(false);
  s52.stop();
});

test("0.53 New shell: pane_open_shell, owned; typing and resize go straight to it; close drops it", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  const id = await store.newShell();
  expect(id).toBe("main/w1:p101");
  expect(mock.callsOf("paneOpenShell").length).toBe(1);
  expect(mock.callsOf("tabCreate").length + mock.callsOf("paneSplit").length).toBe(0);
  await until(() => store.panes().some((p) => p.id === id));
  // 0.54: "shell N" names it (pane_list name / title); the next one is "shell 2".
  expect(mock.callsOf("paneOpenShell")[0][3]).toBe("shell 1");
  expect(store.panes().find((p) => p.id === id)?.title).toBe("shell 1");

  expect(store.ownsPane(id)).toBe(true);
  // Typing: raw bytes, no candi confirm for an owned shell.
  await store.paneWrite(id!, "echo hi\r");
  expect(mock.callsOf("paneWrite").at(-1)).toEqual([id, "echo hi\r"]);
  expect(mock.data.paneText[id!]).toContain("hi\n$ ");
  await store.paneResize(id!, 100, 30);
  expect(mock.paneSizes[id!]).toEqual({ cols: 100, rows: 30 });
  await store.paneClose(id!);
  expect(store.ownsPane(id)).toBe(false);
  expect(store.panes().some((p) => p.id === id)).toBe(false);
  store.stop();
});

test("0.53: a shell the app did not open still needs the candi confirm (the refusal, not a toast, with refusalShown)", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  // A shell the host's own user opened (tab_create from elsewhere): not owned.
  await mock.tabCreate("shell");
  const shell = mock.data.panes.find((p) => !p.agent && p.kind === "shell")!;
  let err = "";
  await store.paneWrite(shell.id, "ls\r", { refusalShown: true }).catch((e: unknown) => (err = String(e)));
  expect(err).toContain("confirm_nobody");
  expect(store.lastError()).toBe(null);
  // pane_resize of a pane it did not open is never even sent (candi shares that tab's size with
  // the user's TUI: a resize there repaints every harness in it).
  await store.paneResize(shell.id, 80, 24);
  expect(mock.callsOf("paneResize").length).toBe(0);
  expect(mock.paneSizes[shell.id]).toBe(undefined);
  store.stop();
});

/** Operator calls that move candi's tab geometry, focus or navigation (the scroll jump). */
const GEOMETRY_CALLS = ["paneResize", "paneFocus", "tabFocus", "workspaceFocus", "paneZoom", "splitResize", "layoutApply", "tabMove", "tabCreate", "paneSplit", "paneOpenShell", "paneClose"];

test("connected and watching agent panes, prompting an agent: no call that resizes, focuses or navigates candi", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  const agents = mock.data.panes.filter((p) => p.agent);
  expect(agents.length).toBeGreaterThan(0);
  const stops = agents.map((p) => store.watchPane(p.id));
  store.setVisiblePanes(agents.map((p) => p.id));
  const a = store.agents()[0];
  await store.agentPrompt(a.id, "hello");
  await until(() => mock.callsOf("paneRead").length >= 6);
  // The agent pane never gets a size, not even one passed straight to the store.
  await store.paneResize(agents[0].id, 120, 40);
  for (const m of GEOMETRY_CALLS) expect([m, mock.callsOf(m).length]).toEqual([m, 0]);
  stops.forEach((s) => s());
  store.stop();
});

test("0.52 New shell keeps tab_create / pane_split; typing is parsed (no pane_write)", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  const id = await store.newShell();
  expect(id).not.toBe(null);
  expect(mock.callsOf("paneOpenShell").length).toBe(0);
  expect(mock.callsOf("tabCreate").length + mock.callsOf("paneSplit").length).toBe(1);
  expect(store.ownsPane(id)).toBe(false);
  store.stop();
});

test("0.53 latency: the footer number comes from ping; a 0.52 host times host_info", async () => {
  const mock = MockBackend.v53();
  mock.latency = 5;
  const store = await open(mock, { latencyPingMs: 30 });
  // At connect host_info is timed (features unknown yet); then ping's own rtt.
  await until(() => mock.callsOf("ping").length >= 1 && store.latencyMs() === 5);
  const hi = mock.callsOf("hostInfo").length;
  await until(() => mock.callsOf("ping").length >= 3);
  expect(mock.callsOf("hostInfo").length).toBe(hi);
  store.stop();
  const old = MockBackend.v52();
  const s52 = await open(old, { latencyPingMs: 30 });
  await until(() => old.callsOf("hostInfo").length >= 2);
  expect(old.callsOf("ping").length).toBe(0);
  s52.stop();
});

test("0.53 busy: the host's state as is: no BB-H2 tool-call guess and no program_status guess", () => {
  const base = { pane: null, agentStatus: null, hostState: "idle", stateSince: 100, now: 200_000 };
  const lastTool = { name: "Bash", input_summary: "sleep 40", at: 150 };
  expect(busyOf({ ...base, lastTool })).toBe(true);
  expect(busyOf({ ...base, lastTool, trustHost: true })).toBe(false);
  const pane = { id: "p", focused: false, program_status: { state: "working", seen: false, source: "osc7501" } };
  expect(busyOf({ ...base, pane, trustHost: true })).toBe(false);
  expect(busyOf({ ...base, hostState: "working", trustHost: true })).toBe(true);
  // The host's queue still says busy.
  expect(busyOf({ ...base, hostQueued: true, trustHost: true })).toBe(true);
});

test("0.53 host: an idle agent with a newer last_tool reads idle (the host would say working)", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  await until(() => store.agentViews().length > 0);
  const a = mock.data.board.agents.find((x) => x.name === "worker-3")! as AgentSummary;
  const since = Math.floor(Date.now() / 1000) - 30;
  Object.assign(a, { state: "idle", state_since: since, last_tool: { name: "Bash", input_summary: "sleep 40", at: since + 4 } });
  await store.refreshTeam();
  await until(() => store.agentView("worker-3")?.hostState === "idle");
  await sleep(60);
  expect(store.agentView("worker-3")!.busy).toBe(false);
  expect(store.agentView("worker-3")!.state).not.toBe("working");
  store.stop();
});

test("0.53 Stop: 'Stopping…' until the host's own idle; the pane's interrupt mark is not taken as idle", async () => {
  const mock = MockBackend.v53();
  const store = await open(mock);
  await until(() => store.agentView("worker-3")?.busy === true);
  mock.setPaneText("w1:p4", "⏺ Bash(ls)\n✻ Working… (12s · esc to interrupt)\n❯ ");
  await store.stopAgent("worker-3");
  expect(mock.callsOf("agentInterrupt").at(-1)?.[0]).toBe("worker-3");
  expect(store.agentView("worker-3")?.stopping).toBe(true);
  mock.setPaneText("w1:p4", "⏺ Bash(ls)\n  ⎿  Interrupted · What should Claude do instead?\n❯ ");
  await sleep(200);
  // 0.50-0.52 would read idle here (optimistic); 0.53 waits for the host.
  expect(store.agentView("worker-3")?.busy).toBe(true);
  expect(store.agentView("worker-3")?.stopping).toBe(true);
  await sleep(1100);
  mock.setAgentState("worker-3", "idle");
  await until(() => store.agentView("worker-3")?.hostState === "idle");
  const v = store.agentView("worker-3")!;
  expect([v.busy, v.stopping, v.state]).toEqual([false, false, "idle"]);
  store.stop();
});

test("0.53 stacked prompts: a box on the screen behind a `working` host is not a prompt (the host reports pending)", async () => {
  const box = "╭──────╮\n│ Bash command\n│ rm -rf dist\n│ Do you want to proceed?\n│ ❯ 1. Yes\n│   2. No\n╰──────╯\n";
  for (const [mock, expected] of [
    [MockBackend.v53(), null],
    [MockBackend.v52(), "permission"],
  ] as const) {
    const store = await open(mock);
    await until(() => store.agentView("worker-3")?.hostState === "working");
    mock.setPaneText("w1:p4", box);
    // Older hosts: the quiet-pane sweep reads the box (v6 F4); 0.53 does not.
    await sleep(400);
    expect(store.agentView("worker-3")?.needsInput?.kind ?? null).toBe(expected);
    store.stop();
  }
});

test("0.54 New shell names: shell N after the highest shell N among pane names and titles", async () => {
  expect(nextShellName([])).toBe("shell 1");
  expect(nextShellName([{ title: "shell" }, { title: "claude" }])).toBe("shell 1");
  expect(nextShellName([{ name: "shell 2", title: "shell 2" }, { title: "shell 7" }, { name: "shell x" }])).toBe("shell 8");
  const mock = MockBackend.v53();
  const store = await open(mock);
  await store.newShell();
  await store.newShell();
  expect(mock.callsOf("paneOpenShell").map((c) => c[3])).toEqual(["shell 1", "shell 2"]);
  // 0.54 pane_resize answers data.code refused for a pane the host does not count as ours: never
  // an error in the app (no toast, no background status).
  const id = store.ownedPanes()[0];
  mock.ownedPanes.delete(id);
  await store.paneResize(id, 90, 20);
  expect(mock.callsOf("paneResize").length).toBe(1);
  expect(store.backgroundError()).toBe(null);
  expect(store.lastError()).toBe(null);
  store.stop();
});

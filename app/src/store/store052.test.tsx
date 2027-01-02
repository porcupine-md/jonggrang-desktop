// SDK 0.52 on the store: needs_input options from the host (pane rows win over the screen
// parse; trust_folder; stacked prompts by `pending`), team_status task detail (claimed_at /
// commit / files) instead of the events_history ledger, last_tool as the activity line
// (no transcript reads), the live model / permission_mode from agent.state, and the
// lease-request calls. Each feature also has its older-host path checked.
import { expect, test } from "nsh/test";
import { createStore, MockBackend, type AgentSummary } from "./index";
import { lastToolOfHost, needsInputOfHost, promptKeyOf } from "./agentModel";
import { leaseRequestOfHost } from "./store";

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

// ------------------------------------------------------------ needs_input (pure)

const PANE_ROWS = [
  { key: "1", label: "Yes" },
  { key: "2", label: "Yes, and don't ask again for rm commands" },
  { key: "3", label: "Yes, and switch to auto mode" },
  { key: "4", label: "No, and tell Claude what to do differently (esc)" },
];

test("0.52 needs_input: pane options are the card's rows, tool/target its command, over the screen parse", () => {
  const screen = { kind: "permission" as const, title: "Bash command", question: "Do you want to proceed?", command: null, options: [{ key: "1", label: "Yes (screen)" }, { key: "2", label: "No (screen)" }], raw_box: "box" };
  const n = needsInputOfHost({ kind: "permission", text: "Claude needs your permission to use Bash", tool: "Bash", target: "rm -rf dist", options: PANE_ROWS, options_source: "pane", answer_keys: ["1", "2", "3", "4"] }, screen);
  expect(n.kind).toBe("permission");
  expect(n.options.map((o) => `${o.key}:${o.label}`)).toEqual(PANE_ROWS.map((o) => `${o.key}:${o.label}`));
  expect(n.command).toBe("rm -rf dist");
  expect(n.title).toBe("Bash command");
  // Without a screen at all.
  expect(needsInputOfHost({ kind: "permission", tool: "Bash", target: "npm test", options: PANE_ROWS, options_source: "pane" }).command).toBe("npm test");
});

test("0.52 needs_input: fallback options keep the screen's labels and the Esc deny (older-host path)", () => {
  const screen = { kind: "permission" as const, title: "Bash command", question: "Proceed?", command: "ls", options: [{ key: "1", label: "Yes" }, { key: "2", label: "Yes, always" }, { key: "3", label: "No" }], raw_box: "" };
  const n = needsInputOfHost({ kind: "permission", options: [{ key: "1", label: "" }, { key: "2", label: "" }, { key: "3", label: "" }], options_source: "fallback", answer_keys: ["1", "2", "3"] }, screen);
  expect(n.options.map((o) => o.label)).toEqual(["Yes", "Yes, always", "No"]);
  // 0.50 shape (answer_keys only, no screen): the default labels plus Esc.
  const old = needsInputOfHost({ text: "Bash: rm -rf dist", answer_keys: ["1", "2", "3"] });
  expect(old.options.map((o) => o.key)).toEqual(["1", "2", "Escape"]);
});

test("0.52 needs_input: trust_folder is the trust prompt with the pane's rows", () => {
  const n = needsInputOfHost({ kind: "trust_folder", text: "Do you trust the files in this folder?", dialog: "trust", options: [{ key: "1", label: "Yes, proceed" }, { key: "2", label: "No, exit" }], options_source: "pane" });
  expect(n.title).toBe("Trust this folder?");
  expect(n.options.map((o) => o.key)).toEqual(["1", "2"]);
});

test("0.52 stacked prompts: the prompt key moves with `pending`; hosts without it use state_since", () => {
  expect(promptKeyOf({ state_since: 10, needs_input: { pending: 2 } })).toBe("10:2");
  expect(promptKeyOf({ state_since: 10, needs_input: { pending: 1 } })).toBe("10:1");
  expect(promptKeyOf({ state_since: 10, needs_input: { text: "x" } })).toBe(10);
});

test("0.52 last_tool line and lease request mapping", () => {
  expect(lastToolOfHost({ name: "Edit", input_summary: "src/a.ts", added: 9, removed: 1 })).toBe("Edit src/a.ts +9 −1");
  expect(lastToolOfHost({ name: "Bash", input_summary: "npm test", added: null, removed: null })).toBe("Bash npm test");
  expect(lastToolOfHost(null)).toBe(null);
  expect(leaseRequestOfHost({ id: 7, path: "src/a.ts", glob: "src/**", from_agent: "worker-2", to_task: "t1", reason: "why", at: 10 })).toEqual({
    id: "host:7", hostId: 7, from: "worker-2", glob: "src/**", path: "src/a.ts", task: "t1", reason: "why", at: 10000,
  });
});

// ------------------------------------------------------------ the store on a 0.52 host

test("0.52 host: the card shows the host's pane rows; a stacked prompt stays after one answer", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  const w1 = store.agentView("worker-1")!;
  expect(w1.state).toBe("needs-you");
  expect(w1.needsInput?.options.map((o) => o.key)).toEqual(["1", "2", "3", "4"]);
  expect(w1.needsInput?.command).toBe("rm -rf dist");
  // Two stacked prompts: answering one hides it, the host's pending 1 is the next one.
  const a = mock.data.board.agents.find((x) => x.name === "worker-1") as AgentSummary;
  a.needs_input = { ...a.needs_input!, pending: 2 };
  mock.setAgentState("worker-1", "needs_input", a.needs_input);
  await until(() => store.agentView("worker-1")?.needsInput !== null && (store.agents().find((x) => x.name === "worker-1") as AgentSummary).needs_input?.pending === 2);
  await store.approve("worker-1", "1");
  // (worker-1 also has a candi confirm in the fixture, so its state stays needs-you: check the card.)
  await until(() => store.agentView("worker-1")?.needsInput === null);
  const since = (store.agents().find((x) => x.name === "worker-1") as AgentSummary).state_since;
  // The host reports the next one: same state and since, one fewer pending.
  Object.assign(a, { needs_input: { ...a.needs_input!, pending: 1, target: "rm -rf build" }, state_since: since });
  mock.emit({ type: "agent_state", agent: a.id, project: mock.data.board.project ?? null, state: "needs_input", from: "needs_input", since, needs_input: a.needs_input, raw: { kind: "agent.state", data: { state: "needs_input", from: "needs_input", since, detail: a.needs_input } } });
  await until(() => store.agentView("worker-1")?.needsInput != null);
  expect(store.agentView("worker-1")?.needsInput?.command).toBe("rm -rf build");
  store.stop();
});

test("0.52 host: task detail comes from team_status, not events_history or diffs", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  await sleep(60);
  expect(mock.callsOf("taskLedger").length).toBe(0);
  expect(store.taskMeta("theme")).toMatchObject({ claimedAt: (1798790000 - 3000) * 1000, claimedBy: "worker-6", commit: "a1b2c3d4e5", files: 4 });
  expect(store.taskMeta("docs")).toMatchObject({ claimedAt: null, claimedBy: null, files: 0 });
  expect(await store.loadTaskFiles("api-routes")).toBe(3);
  expect(mock.callsOf("diff").length).toBe(0);
  // task_get's gate gives the pass time of the open task.
  await store.openTask("theme");
  expect(store.taskMeta("theme").doneAt).toBe((1798790000 - 2000) * 1000);
  store.stop();
});

test("older host: task detail still comes from the events_history ledger and the diff", async () => {
  const mock = MockBackend.v50();
  mock.data.taskLedger = [{ task: "theme", claimed_at: 1798786100, claimed_by: "a7", done_at: 1798786900, commit: "9f2c3e1" }];
  const store = await open(mock);
  await until(() => store.taskMeta("theme").commit === "9f2c3e1");
  expect(mock.callsOf("taskLedger").length).toBeGreaterThan(0);
  expect(await store.loadTaskFiles("theme")).not.toBe(null);
  expect(mock.callsOf("diff").length).toBe(1);
  store.stop();
});

test("0.52 host: last_tool is the activity line with no transcript read; agent.state moves it", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  await until(() => store.agentView("worker-3")?.activity === "Edit src/api/users.ts +9 −1");
  mock.setAgentLive("worker-3", { last_tool: { name: "Bash", input_summary: "npm test", at: 1798790300, added: null, removed: null } });
  await until(() => store.agentView("worker-3")?.activity === "Bash npm test");
  await sleep(100);
  expect(mock.callsOf("agentTranscript").length).toBe(0);
  store.stop();
});

test("0.52 host: the live model, permission_mode and budget follow agent.state", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  const w3 = () => store.agents().find((x) => x.name === "worker-3") as AgentSummary;
  expect([w3().model, w3().launch_model, w3().permission_mode]).toEqual(["claude-opus-5-5", "sonnet", "acceptEdits"]);
  const fetches = mock.callsOf("teamStatus").length;
  mock.setAgentLive("worker-3", { model: "claude-haiku-5-5", permission_mode: "plan", context_budget: 100000 });
  await until(() => w3().model === "claude-haiku-5-5");
  expect(w3().permission_mode).toBe("plan");
  expect(store.agentView("worker-3")?.contextBudget).toBe(100000);
  expect(mock.callsOf("teamStatus").length).toBe(fetches);
  store.stop();
});

test("0.52 host: lease requests are listed, released and kept through the host; events refresh them", async () => {
  const mock = MockBackend.v52();
  const store = await open(mock);
  await until(() => store.leaseRequests().length === 1);
  expect(store.hostLeaseRequestsOn()).toBe(true);
  const r = store.leaseRequests()[0];
  expect([r.from, r.glob, r.task, r.hostId]).toEqual(["worker-2", "src/api/**", "api-routes", 1]);
  // It reaches the Inbox as a needs-you item.
  expect(store.attention().some((x) => x.kind === "lease" && x.agent === "worker-2")).toBe(true);
  await store.leaseRelease(r);
  expect(mock.callsOf("leaseRelease").at(-1)).toEqual(["api-routes", "src/api/**", false]);
  await until(() => store.leaseRequests().length === 0);
  // A new request arrives by event; Keep declines it.
  mock.requestLease({ id: 2, path: "src/login/Form.tsx", glob: "src/login/**", from_agent: "worker-5", to_task: "login-form", to_agent: "worker-1", reason: "shared type", at: 1798790100 });
  await until(() => store.leaseRequests().length === 1);
  await store.leaseKeep(store.leaseRequests()[0], "not yet");
  expect(mock.callsOf("leaseKeep").at(-1)).toEqual([2, "not yet"]);
  await until(() => store.leaseRequests().length === 0);
  store.stop();
});

test("older host: no lease_requests call; the model's own list is used", async () => {
  const mock = MockBackend.v50();
  const store = await open(mock);
  await sleep(60);
  expect(mock.callsOf("leaseRequests").length).toBe(0);
  expect(store.hostLeaseRequestsOn()).toBe(false);
  store.setLeaseRequests([{ id: "r1", from: "worker-3", glob: "src/login/**", task: "login-form" }]);
  expect(store.leaseRequests().map((x) => x.id)).toEqual(["r1"]);
  store.stop();
});

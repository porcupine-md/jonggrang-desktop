// design/v6-PERF.md C2 / C5 targets, timed headless over a serial mock of the 0.51 stdio host:
// every call is served one at a time with the profile's host costs (team_status {project} of a
// busy project 470 ms, pane_list {all_sessions} 160 ms, team_status / review 2 ms, pane_read /
// workspace_list / tab_list 15 ms, events_history 28 ms), and events_wait answers on a 575 ms
// grid, off the serial line (the bridge runs it on a second child). 14 running projects.
//
// - Open app → board usable: from the Open press (setProject) on the first-run screen, or from a
//   reopening connect(machine, project), until the open project's board and tasks are set.
// - Event → board move: a delta-less task.claimed (0.51: at a random phase of the events_wait grid;
//   0.52-push: delivered as soon as it is emitted),
//   until store.tasks() shows it claimed; split into the wait for delivery (the host's
//   cadence) and the app's part after delivery. On 0.52 the real host part (event → bridge,
//   v6-PERF §4: p90 139 ms) is added to the app part for the <150 ms total.
import { expect, test } from "nsh/test";
import { createStore, MockBackend, mockData, type Board, type JgEvent, type TaskDetail } from "./index";

const EVENTS_WAIT_MS = 575;
/** 0.52 push, host event → bridge p90 on a real host (v6-PERF §4, t8). */
const HOST_P90_052_MS = 139;
/** Host time of each call on the stdio server (ms), from the v6 profile; others 15 ms. */
const COST: Record<string, number> = {
  teamStatusOf: 470,
  panes: 160,
  teamStatus: 2,
  reviews: 2,
  reviewList: 2,
  agentTranscript: 2,
  paneRead: 15,
  workspaces: 15,
  tabs: 15,
  taskLedger: 28,
  pendingConfirms: 28,
};
const N_PROJECTS = 14;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function until(cond: () => boolean, ms = 15000, step = 2): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await sleep(step);
  }
}

const pathOf = (i: number) => `/w/p${String(i).padStart(2, "0")}`;
const nameOf = (i: number) => `p${String(i).padStart(2, "0")}`;

function boardOf(i: number): { board: Board; tasks: Record<string, TaskDetail> } {
  const tasks: TaskDetail[] = Array.from({ length: 30 }, (_, k) => ({
    id: `${nameOf(i)}-t${k}`,
    title: `Task ${k}`,
    status: k < 20 ? "queued" : "done",
    goal: "g",
  }));
  return {
    board: {
      project: pathOf(i),
      tasks: tasks.map(({ id, title, status }) => ({ id, title, status })),
      agents: [
        { id: "a1", name: "lead", role: "lead", kind: "claude", status: "idle" },
        { id: "a2", name: "worker-1", role: "worker", kind: "claude", status: "working" },
      ],
      leases: [],
      approvals: [],
    } as unknown as Board,
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
  };
}

/** How events reach the app: "0.51" events_wait on the 575 ms grid; "0.52-push" the moment the
 * host emits them (events/subscribe, v6-PERF §4: the host part is then measured separately). */
type EventProfile = "0.51" | "0.52-push";

/** A 14-project machine whose calls are served one at a time with the profile's costs. */
function serialHost(profile: EventProfile = "0.51") {
  const data = mockData();
  data.projects = {
    session: "main",
    projects: Array.from({ length: N_PROJECTS }, (_, k) => ({ name: nameOf(k + 1), path: pathOf(k + 1), running: true, session: "main", workspace: "w1" })),
  };
  const first = boardOf(1);
  data.board = first.board;
  data.tasks = first.tasks;
  const boards: Record<string, { board: Board; tasks: Record<string, TaskDetail> }> = {};
  for (let k = 2; k <= N_PROJECTS; k++) boards[nameOf(k)] = boardOf(k);
  data.extras = { boards, diffs: {}, files: {}, memory: [], report: {}, prompts: {} };
  const m = new MockBackend(data);
  m.ambiguousProject = true;
  m.deltas = false;
  const self = m as unknown as {
    call: <T>(method: string, args: unknown[], fn: () => T) => Promise<T>;
    failures: Record<string, string>;
  };
  let chain: Promise<void> = Promise.resolve();
  self.call = async <T,>(method: string, args: unknown[], fn: () => T): Promise<T> => {
    m.calls.push([method, args]);
    const mine = chain.then(() => sleep(COST[method] ?? 15));
    chain = mine.then(() => undefined);
    await mine;
    const fail = self.failures[method];
    if (fail) throw new Error(fail);
    const v = fn();
    return (v === undefined ? v : JSON.parse(JSON.stringify(v))) as T;
  };
  // 0.51: events_wait answers on a 575 ms grid, with whatever came since (often nothing).
  // 0.52 push: the batch arrives as soon as the host emits it (the mock's own long-poll).
  const origin = Date.now();
  const delivered: { at: number; events: JgEvent[] }[] = [];
  const next = m.nextEvents.bind(m);
  m.nextEvents = async (cursor, kinds, timeoutSec) => {
    if (profile === "0.52-push") {
      const b = await next(cursor, kinds, timeoutSec);
      if (b.events.length) delivered.push({ at: Date.now(), events: b.events });
      return b;
    }
    await sleep(EVENTS_WAIT_MS - ((Date.now() - origin) % EVENTS_WAIT_MS));
    const b = await next(cursor, kinds, 0);
    if (b.events.length) delivered.push({ at: Date.now(), events: b.events });
    return b;
  };
  return { m, delivered };
}

async function started(profile: EventProfile = "0.51") {
  const { m, delivered } = serialHost(profile);
  const store = createStore(m);
  store.start();
  await until(() => store.machines().length === 1);
  return { m, store, delivered };
}

const boardReady = (store: ReturnType<typeof createStore>, i: number) =>
  store.board()?.project === pathOf(i) && store.tasks().some((t) => t.id === `${nameOf(i)}-t0`);

/** Open delays after the project list shows (ms): the press lands at several phases of the sweep. */
const OPEN_AFTER = [0, 150, 300, 450, 600, 900];

test("v6-PERF C5: Open app shows the open project's board within 1 s on a 14-project serial host", async () => {
  const firstRun: number[] = [];
  for (const wait of OPEN_AFTER) {
    const { store } = await started();
    void store.connect("devbox");
    await until(() => store.online() && store.projects().length === N_PROJECTS);
    // FirstRun's effect (agent counts of every project), then the user picks and presses Open.
    void store.refreshProjectTeams();
    await sleep(wait);
    const open = Date.now();
    void store.setProject(pathOf(7)).catch(() => {});
    await until(() => boardReady(store, 7));
    firstRun.push(Date.now() - open);
    store.stop();
  }
  // Reopening: a later launch connects straight to the saved project (a fresh host).
  const { store } = await started();
  const t1 = Date.now();
  void store.connect("devbox", pathOf(9));
  await until(() => boardReady(store, 9));
  const reopenMs = Date.now() - t1;
  store.stop();
  console.log(`PERF C5 first run Open → board [${firstRun.join(", ")}] ms (Open ${OPEN_AFTER.join("/")} ms after the list); reopen connect → board ${reopenMs} ms`);
  // Target 1 s (measured ≤0.55 s: at worst one 470 ms team_status {project} is ahead of the board's).
  expect(Math.max(...firstRun)).toBeLessThan(1000);
  expect(reopenMs).toBeLessThan(1000);
});

/** Times 16 delta-less task.claimed events on project 3 until store.tasks() shows them claimed. */
async function measureClaims(profile: EventProfile) {
  const { m, store, delivered } = await started(profile);
  await store.connect("devbox", pathOf(3));
  await until(() => boardReady(store, 3));
  // Steady state: the project sweep is over (the serial line is quiet).
  await until(() => Object.keys(store.projectTeams()).length === N_PROJECTS, 20000, 20);
  await sleep(300);
  const total: number[] = [];
  const host: number[] = [];
  const app: number[] = [];
  for (let k = 0; k < 16; k++) {
    await sleep(Math.floor(Math.random() * EVENTS_WAIT_MS) + 100);
    const id = `${nameOf(3)}-t${k}`;
    const t = m.data.board.tasks.find((x) => x.id === id)!;
    t.status = "claimed";
    t.assignee = "worker-1";
    const at = Date.now();
    m.ledger("task", "claimed", id, "a2");
    await until(() => store.tasks().some((x) => x.id === id && x.status === "claimed"), 5000, 1);
    const moved = Date.now();
    const got = delivered.find((d) => d.events.some((e) => (e as { task?: string }).task === id))!.at;
    total.push(moved - at);
    host.push(got - at);
    app.push(moved - got);
  }
  // The card also names its assignee and the agent its task (from the event, before team_status).
  const last = store.tasks().find((x) => x.id === `${nameOf(3)}-t15`)!;
  expect(last.assignee).toBe("worker-1");
  const f = (xs: number[]) => `p50 ${pct(xs, 50)} p90 ${pct(xs, 90)} max ${Math.max(...xs)}`;
  console.log(`PERF C2 [${profile}] event → move ${f(total)}; delivery ${f(host)}; app ${f(app)} (ms, n=${total.length})`);
  store.stop();
  return { total, host, app };
}

test("v6-PERF C2: a delta-less task.claimed moves the card within the events_wait cadence plus <150 ms (0.51)", async () => {
  const { total, app } = await measureClaims("0.51");
  expect(pct(app, 90)).toBeLessThan(150);
  // The host part is the random phase of the 575 ms grid (0.52 push removes it): bound the total by one poll.
  expect(Math.max(...total)).toBeLessThan(EVENTS_WAIT_MS + 150);
});

test("v6-PERF C2: on a 0.52 pushing host a delta-less task.claimed moves the card in <150 ms", async () => {
  const { total, app } = await measureClaims("0.52-push");
  // Patched from the event itself: no teamDebounceMs and no team_status in the timed path, so
  // the real host's p90 plus the app's p90 stays under 150 ms.
  console.log(`PERF C2 [0.52-push] total on a real host ≈ p90 ${HOST_P90_052_MS} + ${pct(app, 90)} ms`);
  expect(HOST_P90_052_MS + pct(app, 90)).toBeLessThan(150);
  expect(pct(total, 90)).toBeLessThan(150);
});

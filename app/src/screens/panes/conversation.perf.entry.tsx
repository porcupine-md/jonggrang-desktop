// Perf entry for design/v6-PERF.md C3 targets (conversation.perf.test.tsx): the
// app's production store and agent-model timings over a MockBackend whose calls
// are served one at a time, 15 ms each, like the real stdio host. One agent
// (worker-3, pane w1:p4) is busy: its pane prints every 200 ms, and on the 0.50
// host its transcript grows every 2 s. A board TUI pane (w1:p10) prints every
// 200 ms too. Every other agent is idle with no prompt up.
//
// The test picks the host (btn-v50 / btn-v49), then measures windows between
// `mark` and `snap`: the board alone, then with worker-3's Conversation open.
// `prompt` puts a permission box on worker-3; a press of Allow once (approval-1)
// is timed from the press to the end of its pane_keys (queue wait included).
import { mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore, V4_SCREENS, type Store } from "../../store";
import type { LayoutClass } from "../types";
import type { PaneHostApi } from "./index";
import { AgentScreen } from "./index";

/** Per-call host time of the serial mock (ms): the real host answers a small call in ≈10–20 ms. */
const LATENCY_MS = 15;
/** The real host's events_wait cadence (ms). */
const EVENTS_WAIT_MS = 575;
const AGENT = "worker-3";
const AGENT_PANE = "w1:p4";
const BOARD_PANE = "w1:p10";

let mock: MockBackend | null = null;
let store: Store | null = null;
/** Timestamped calls: [method, args, at]. */
const log: [string, unknown[], number][] = [];
let pending = 0;
/** When the serial host served each call: [start, end] (ms). */
const served: [number, number][] = [];
let keys: { ahead: number; at: number; doneAt: number } | null = null;

/** Serves every `call` one after another, LATENCY_MS each (the real host is one stdio line). */
function serialize(m: MockBackend): void {
  let chain: Promise<void> = Promise.resolve();
  const self = m as unknown as {
    call: <T>(method: string, args: unknown[], fn: () => T) => Promise<T>;
    failures: Record<string, string>;
    calls: [string, unknown[]][];
  };
  self.call = async <T,>(method: string, args: unknown[], fn: () => T): Promise<T> => {
    self.calls.push([method, args]);
    const at = Date.now();
    const ahead = pending;
    pending += 1;
    let start = 0;
    const mine = chain.then(() => {
      start = Date.now();
      return new Promise<void>((r) => setTimeout(r, LATENCY_MS));
    });
    chain = mine;
    await mine;
    pending -= 1;
    served.push([start, Date.now()]);
    if (method === "paneKeys" && !keys) keys = { ahead, at, doneAt: Date.now() };
    const fail = self.failures[method];
    if (fail) throw new Error(fail);
    const v = fn();
    return (v === undefined ? v : JSON.parse(JSON.stringify(v))) as T;
  };
  // Calls that bypass `call` (nextEvents, paneStream) are logged from `calls` by `sync`.
  // The stdio events_wait answers about every 575 ms however early the event came (v6-PERF
  // C2): without this the mock answers every event at once (≈10 polls/s here).
  const next = m.nextEvents.bind(m);
  m.nextEvents = async (cursor, kinds, timeoutSec) => {
    const t0 = Date.now();
    const b = await next(cursor, kinds, timeoutSec);
    const wait = EVENTS_WAIT_MS - (Date.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    return b;
  };
}

let seen = 0;
function sync(): void {
  if (!mock) return;
  const now = Date.now();
  for (; seen < mock.calls.length; seen++) log.push([mock.calls[seen][0], mock.calls[seen][1], now]);
}

function build(v50: boolean): void {
  const m = v50 ? MockBackend.v50() : MockBackend.v4();
  const d = m.data;
  // Only worker-3 works; nobody has a prompt up (the busy-agent case).
  for (const a of d.board.agents as { name: string; status?: string | null; state?: string; needs_input?: unknown }[]) {
    if (a.name === AGENT) continue;
    if (a.status === "working") a.status = "idle";
    if (v50) Object.assign(a, { state: "idle", needs_input: null });
  }
  for (const p of d.panes) {
    if (p.id === AGENT_PANE || !p.agent) continue;
    p.agent.status = "idle";
    p.program_status = { state: "idle", seen: true, source: "agent", app: "claude" };
    p.unseen = false;
    d.paneText[p.id] = V4_SCREENS.idle;
  }
  // The board TUI pane (no agent), as `jonggrang board` runs in the team tab.
  d.panes.push({ ...d.panes[0], id: BOARD_PANE, title: "board", kind: "shell", focused: false, agent: null, program_status: null, unseen: false } as (typeof d.panes)[number]);
  d.paneText[BOARD_PANE] = "jonggrang board\n";
  serialize(m);
  mock = m;
  store = setStore(m, { model: { notify: () => {}, setBadge: () => {} } });
  void store.connect("devbox", "app").catch(() => {});

  let n = 0;
  setInterval(() => {
    n += 1;
    m.appendPane(BOARD_PANE, `\u001b[2J board tick ${n}\n`);
    if (busy) m.appendPane(AGENT_PANE, `⏺ step ${n}\n✻ Working… (${n}s · esc to interrupt)\n`);
    if (busy && v50 && n % 10 === 0) m.appendTranscript(AGENT, { id: `x${n}`, kind: "assistant", text: `Step ${n} done.` });
  }, 200);
  host.set(v50 ? "v50" : "v49");
}

let busy = true;
const host = signal("");
const conv = signal(false);
const stats = signal("");
let markAt = 0;
let markIdx = 0;
const windows: Record<string, unknown> = {};

function snap(name: string): void {
  sync();
  const now = Date.now();
  const slice = log.slice(markIdx);
  const byMethod: Record<string, number> = {};
  for (const [m] of slice) byMethod[m] = (byMethod[m] ?? 0) + 1;
  const agentReads = slice.filter(([m, a]) => (m === "paneRead" || m === "paneStream" || m === "paneReadAnsi") && a[0] === AGENT_PANE).length;
  const total = slice.length;
  const events = byMethod.nextEvents ?? 0;
  const secs = (now - markAt) / 1000;
  // What a click at a random moment of the window waits for the host line (the calls
  // already queued or in service), sampled every ms; `busyPct` is the line's load.
  const spans = served.filter(([, e]) => e > markAt).sort((a, b) => a[0] - b[0]);
  const waits: number[] = [];
  let busyMs = 0;
  for (let t = markAt, i = 0, until = 0; t < now; t++) {
    while (i < spans.length && spans[i][0] <= t) until = Math.max(until, spans[i++][1]);
    const w = Math.max(0, until - t);
    if (w > 0) busyMs += 1;
    waits.push(w);
  }
  waits.sort((a, b) => a - b);
  const pct = (q: number) => waits[Math.min(waits.length - 1, Math.floor(q * waits.length))] ?? 0;
  const clickWait = { p50: pct(0.5), p90: pct(0.9), p99: pct(0.99), max: waits[waits.length - 1] ?? 0 };
  const streams = mock?.streamCount(AGENT_PANE) ?? 0;
  windows[name] = { secs, total, perSec: total / secs, nonEventPerSec: (total - events) / secs, agentReads, streams, busyPct: (100 * busyMs) / Math.max(1, waits.length), clickWait, byMethod };
  stats.set(JSON.stringify({ host: host(), windows, keys }));
}

const width = () => windowSize().width;
const shell: PaneHostApi = {
  open: () => {},
  back: () => {},
  layout: (): LayoutClass => (width() < 640 ? "mobile" : width() < 1024 ? "tablet" : "desktop"),
  inspect: () => {},
  openPalette: () => {},
  openTask: () => {},
};

const hooks: Record<string, () => void> = {
  "btn-v50": () => build(true),
  "btn-v49": () => build(false),
  mark: () => {
    sync();
    markAt = Date.now();
    markIdx = log.length;
  },
  "snap-board": () => snap("board"),
  "snap-conv": () => snap("conversation"),
  "snap-prompt": () => snap("prompt"),
  open: () => conv.set(true),
  prompt: () => {
    if (!mock) return;
    busy = false;
    mock.setPaneText(AGENT_PANE, V4_SCREENS.permission);
    const p = mock.data.panes.find((x) => x.id === AGENT_PANE)!;
    p.program_status = { state: "blocked", kind: "permission", msg: "Bash: rm -rf target/", seen: false, source: "agent", app: "claude" };
    if (host() === "v50") mock.setAgentState(AGENT, "needs_input", { text: "Bash: rm -rf target/", answer_keys: ["1", "2", "3"] });
    mock.setAgentStatus(AGENT_PANE, "blocked");
  },
  refresh: () => {
    sync();
    stats.set(JSON.stringify({ host: host(), windows, keys }));
  },
};
setInterval(sync, 20);

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col">
        <View class="flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => (
              <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-4 w-4">
                <Text class="text-foreground">·</Text>
              </View>
            )}
          </Each>
          <Text testID="host" class="text-foreground text-[8px]">{host()}</Text>
          <Text testID="stats" class="text-foreground text-[8px]">{stats()}</Text>
        </View>
        <Each of={conv() && store ? [AGENT] : []}>
          {(name) => <AgentScreen store={store!} shell={shell} item={{ kind: "agent", name: name(), project: "app", machine: "devbox" }} />}
        </Each>
      </View>
    )}
  </Window>
));

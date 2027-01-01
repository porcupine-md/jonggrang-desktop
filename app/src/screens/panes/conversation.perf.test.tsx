// design/v6-PERF.md C3 targets, in the headless runner (conversation.perf.entry.tsx):
// with a busy agent's Conversation open, <1.5 operator calls/s and no reads of its pane
// on a 0.50 host (agent_transcript); an Allow click answers in <50 ms of host time on a
// serial host at 15 ms per call. The 0.49 host (scrollback transcript) has its own bound.
import { expect, open, test, type App } from "nsh/test";

const ENTRY = "./conversation.perf.entry.tsx";
const WINDOW_MS = 10_000;
/** The entry's per-call host time (ms). */
const LATENCY_MS = 15;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Win {
  secs: number;
  total: number;
  perSec: number;
  nonEventPerSec: number;
  agentReads: number;
  streams: number;
  busyPct: number;
  clickWait: { p50: number; p90: number; p99: number; max: number };
  byMethod: Record<string, number>;
}
interface Stats {
  host: string;
  windows: { board: Win; conversation: Win; prompt?: Win };
  keys: { ahead: number; at: number; doneAt: number } | null;
}

const stats = (app: App) => JSON.parse(app.texts("id:stats").join("") || "{}") as Stats;

async function measure(host: "v50" | "v49"): Promise<Stats & { clickMs: number }> {
  const app = await open(ENTRY, { width: 1440, height: 900, platform: "linux" });
  await app.press(`id:btn-${host}`);
  await app.waitUntil(() => app.texts("id:host").join("") === host);
  // Board only: the store's own traffic with the busy agent and the board pane printing.
  await sleep(3000);
  await app.press("id:mark");
  await sleep(WINDOW_MS);
  await app.press("id:snap-board");
  // worker-3's Conversation: past its first loads, then a window.
  await app.press("id:open");
  await app.waitFor("id:conversation");
  await sleep(3000);
  await app.press("id:mark");
  await sleep(WINDOW_MS);
  await app.press("id:snap-conv");
  // A permission box: the quiet re-check runs; then Allow once.
  await app.press("id:prompt");
  await app.waitFor("id:approval-card");
  await app.press("id:mark");
  await sleep(6000);
  await app.press("id:snap-prompt");
  const t0 = Date.now();
  await app.press("id:approval-1");
  for (let i = 0; i < 50 && stats(app).keys == null; i++) {
    await sleep(20);
    await app.press("id:refresh");
  }
  const s = stats(app);
  const clickMs = s.keys!.doneAt - t0;
  console.log(`PERF conversation ${JSON.stringify({ ...s, clickMs })}`);
  return { ...s, clickMs };
}

// nextEvents is the host's events_wait cadence (≈575 ms, v6-PERF C2): ≈1.8/s whether or not a
// Conversation is open, and answered off the serial line (the bridge gives events_wait its own
// child). The targets count the other calls, and the Conversation's cost over the board alone.
test("perf C3: 0.50 host, busy agent's Conversation open: <1.5 calls/s, no reads of its pane; Allow <50 ms", async () => {
  const s = await measure("v50");
  const { board, conversation: c, prompt } = s.windows;
  expect(c.agentReads).toBe(0);
  expect(c.streams).toBe(0);
  expect(c.nonEventPerSec).toBeLessThan(1.5);
  expect(c.perSec - board.perSec).toBeLessThan(1);
  // Allow: the calls queued ahead of pane_keys, and what a click at any moment would wait.
  expect(s.keys!.ahead).toBeLessThanOrEqual(1);
  expect(s.keys!.doneAt - s.keys!.at).toBeLessThan(50);
  expect(prompt!.clickWait.p99 + LATENCY_MS).toBeLessThan(50);
}, 90_000);

test("perf C3: 0.49 host (scrollback transcript): 1 Hz reads of the agent pane, <1.5 calls/s; Allow <50 ms", async () => {
  const s = await measure("v49");
  const { board, conversation: c, prompt } = s.windows;
  expect(c.streams).toBe(0);
  expect(c.agentReads).toBeLessThanOrEqual(Math.ceil(c.secs) + 1);
  expect(c.nonEventPerSec).toBeLessThan(1.5);
  expect(c.perSec - board.perSec).toBeLessThan(1.5);
  expect(s.keys!.ahead).toBeLessThanOrEqual(1);
  expect(s.keys!.doneAt - s.keys!.at).toBeLessThan(50);
  expect(prompt!.clickWait.p99 + LATENCY_MS).toBeLessThan(50);
}, 90_000);

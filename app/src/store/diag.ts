// Soak diagnostics (design/stable/ROBUSTNESS.md): host calls per method, JS lag, the store's cache
// sizes, memory, and every connection state and error toast, as one `[jg-diag]` console line each.
// Off unless the Storage key DIAG_KEY holds a period in seconds (a test run writes it before launch);
// the call counter itself is always on and costs one increment per call.
import { effect, perfStats, Storage, untracked } from "nsh";
import type { Backend } from "./backend";

/** Storage key: the logging period in seconds ("60"); missing or 0 = off. */
export const DIAG_KEY = "jonggrang.diag";

/** Host calls made through a counting backend, by method (since launch). */
export const callCounts: Record<string, number> = {};

/** `b` with every method call counted in `callCounts` (the same object otherwise). */
export function countingBackend(b: Backend): Backend {
  return new Proxy(b, {
    get(target, key, recv) {
      const v = Reflect.get(target, key, recv);
      if (typeof v !== "function" || typeof key !== "string") return v;
      return function (this: unknown, ...args: unknown[]) {
        callCounts[key] = (callCounts[key] ?? 0) + 1;
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** What the logger reads from the store. */
export interface DiagSource {
  diagSizes(): Record<string, number>;
  conn(): { state: string; reason?: string | null };
  lastError(): string | null;
  backgroundError(): { text: string; count: number } | null;
}

const LAG_TICK_MS = 50;

/** Lag samples (ms late) → max and p95. */
export function lagStats(samples: readonly number[]): { max: number; p95: number } {
  if (samples.length === 0) return { max: 0, p95: 0 };
  const s = [...samples].sort((a, b) => a - b);
  return { max: Math.round(s[s.length - 1]), p95: Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]) };
}

/** Calls per method between two counts (only the methods that moved). */
export function callDelta(now: Record<string, number>, before: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(now)) {
    const d = v - (before[k] ?? 0);
    if (d > 0) out[k] = d;
  }
  return out;
}

/** Starts logging every `periodSec` seconds; returns stop. */
export function startDiag(src: DiagSource, periodSec: number, log: (line: string) => void = (l) => console.log(l)): () => void {
  const started = Date.now();
  const emit = (kind: string, data: Record<string, unknown>) => log(`[jg-diag] ${JSON.stringify({ kind, t: Math.round((Date.now() - started) / 1000), ...data })}`);
  let lags: number[] = [];
  let expect = performance.now() + LAG_TICK_MS;
  const lagTimer = setInterval(() => {
    const now = performance.now();
    lags.push(Math.max(0, now - expect));
    expect = now + LAG_TICK_MS;
  }, LAG_TICK_MS);
  let before: Record<string, number> = { ...callCounts };
  let last = Date.now();
  const tickTimer = setInterval(() => {
    const now = Date.now();
    const secs = Math.max(1, (now - last) / 1000);
    const calls = callDelta(callCounts, before);
    const total = Object.values(calls).reduce((a, b) => a + b, 0);
    const stats = perfStats();
    emit("tick", {
      callsPerSec: Math.round((total / secs) * 100) / 100,
      calls,
      lag: lagStats(lags),
      memory: stats?.memory ?? null,
      conn: src.conn().state,
      sizes: src.diagSizes(),
    });
    before = { ...callCounts };
    last = now;
    lags = [];
  }, periodSec * 1000);
  // Transitions, as they happen: connection states and the error toast.
  // (Effects live as long as the app: `stopped` silences them.)
  let stopped = false;
  effect(() => {
    const c = src.conn();
    if (!stopped) untracked(() => emit("conn", { state: c.state, reason: c.reason ?? null }));
  });
  effect(() => {
    const e = src.lastError();
    if (e && !stopped) untracked(() => emit("toast", { error: e }));
  });
  effect(() => {
    const b = src.backgroundError();
    if (b && !stopped) untracked(() => emit("background", { error: b.text, count: b.count }));
  });
  emit("start", { periodSec });
  return () => {
    clearInterval(lagTimer);
    clearInterval(tickTimer);
    stopped = true;
  };
}

/** Starts the logger when DIAG_KEY is set (a number of seconds > 0). */
export function maybeStartDiag(src: DiagSource): void {
  Storage.getItem(DIAG_KEY).then(
    (v) => {
      const sec = Number(v);
      if (v && Number.isFinite(sec) && sec > 0) startDiag(src, sec);
    },
    () => undefined,
  );
}

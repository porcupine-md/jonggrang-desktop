// Soak diagnostics (diag.ts): the call counter, the lag and call-delta maths, and the logger's lines.
import { signal } from "nsh";
import { expect, test } from "nsh/test";
import { callCounts, callDelta, countingBackend, lagStats, startDiag } from "./diag";
import { MockBackend } from "./index";

test("countingBackend counts each method call and forwards it", async () => {
  const b = countingBackend(new MockBackend());
  const before = callCounts.machines ?? 0;
  const ms = await b.machines();
  expect(ms.length).toBeGreaterThan(0);
  expect(callCounts.machines).toBe(before + 1);
  expect(b.kind).toBe("mock");
});

test("lagStats and callDelta", () => {
  expect(lagStats([])).toEqual({ max: 0, p95: 0 });
  const s = Array.from({ length: 100 }, (_, i) => i);
  expect(lagStats(s)).toEqual({ max: 99, p95: 95 });
  expect(callDelta({ a: 5, b: 2, c: 1 }, { a: 3, b: 2 })).toEqual({ a: 2, c: 1 });
});

test("startDiag logs start, transitions and periodic ticks, and stops", async () => {
  const conn = signal<{ state: string; reason?: string | null }>({ state: "connecting" });
  const lastError = signal<string | null>(null);
  const lines: string[] = [];
  const stop = startDiag(
    { diagSizes: () => ({ "store.x": 3 }), conn, lastError, backgroundError: () => null },
    0.2,
    (l) => lines.push(l),
  );
  conn.set({ state: "online" });
  lastError.set("boom");
  await new Promise((r) => setTimeout(r, 500));
  stop();
  const parsed = lines.map((l) => JSON.parse(l.replace("[jg-diag] ", "")));
  const kinds = parsed.map((p) => p.kind);
  expect(kinds).toContain("start");
  expect(parsed.filter((p) => p.kind === "conn").map((p) => p.state)).toEqual(["connecting", "online"]);
  expect(parsed.find((p) => p.kind === "toast")!.error).toBe("boom");
  const tick = parsed.find((p) => p.kind === "tick")!;
  expect(tick.sizes["store.x"]).toBe(3);
  expect(typeof tick.callsPerSec).toBe("number");
  const n = lines.length;
  await new Promise((r) => setTimeout(r, 300));
  expect(lines.length).toBe(n);
});

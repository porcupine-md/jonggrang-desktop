// design/v6-PERF.md C1 target, in the headless runner: with the palette open on a
// 90-task board that changes every 100 ms, no JS lag over 150 ms, and the palette
// opens in under 100 ms. The entry (palette.perf.entry.tsx) does the measuring.
import { expect, open, test } from "nsh/test";

const ENTRY = "./palette.perf.entry.tsx";
const OPEN_FOR_MS = 20_000;

interface Stats {
  closedMax: number;
  openMax: number;
  openOver150: number;
  openTicks: number;
  openMs: number;
  tasks: number;
  events: number;
}

test("perf: palette open 20 s on a 90-task board churning every 100 ms stays under 150 ms lag", async () => {
  const app = await open(ENTRY, { width: 1440, height: 900, platform: "linux" });
  await app.waitUntil(() => Number(app.texts("id:tasks").join("")) >= 90);
  await app.press("id:btn-churn");
  await new Promise((r) => setTimeout(r, 2000));
  const t0 = Date.now();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  const seenMs = Date.now() - t0;
  await new Promise((r) => setTimeout(r, OPEN_FOR_MS));
  await new Promise((r) => setTimeout(r, 600));
  const s = JSON.parse(app.texts("id:stats").join("")) as Stats;
  console.log(`PERF palette ${JSON.stringify({ ...s, seenMs })}`);
  expect(s.tasks).toBeGreaterThan(150);
  expect(s.openTicks).toBeGreaterThan(100);
  expect(s.openMax).toBeLessThan(150);
  expect(s.openMs).toBeLessThan(100);
}, 60_000);

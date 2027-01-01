// `nsh test` runs this file headless with the `jonggrang-native` crate linked in.
import { expect, open, test } from "nsh/test";

test("phone width: bottom tabs", async () => {
  const app = await open("./App.tsx", { width: 390, height: 844 });
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:toolbar")).toBe(false);
});

test("desktop width, no machine connected: First run, no sidebar (v4 §3.6)", async () => {
  const app = await open("./App.tsx", { width: 1200, height: 800, platform: "linux" });
  expect(app.shows("id:firstrun-card")).toBe(true);
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:bottombar")).toBe(false);
});

test("dark by default under a light system; the stored choice applies", async () => {
  const desktop = { width: 1200, height: 800, platform: "linux" as const };
  const app = await open("./App.tsx", { ...desktop, colorScheme: "light" });
  expect(app.viewStyle("id:shell")?.backgroundColor).toBe("#121316ff");
  const light = await open("./App.tsx", { ...desktop, colorScheme: "dark", storage: { "jonggrang.theme": "light" } });
  await light.waitUntil(() => light.viewStyle("id:shell")?.backgroundColor === "#f6f6f7ff");
  const system = await open("./App.tsx", { ...desktop, colorScheme: "light", storage: { "jonggrang.theme": "system" } });
  await system.waitUntil(() => system.viewStyle("id:shell")?.backgroundColor === "#f6f6f7ff");
});

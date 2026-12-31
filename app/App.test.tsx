// `nsh test` runs this file headless, in a runner built with the
// `jonggrang-native` crate (after `cargo test` of that crate).
import { expect, open, test } from "nsh/test";

test("phone width: bottom tab bar, no sidebar", async () => {
  const app = await open("./App.tsx", { width: 390, height: 844 });
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:topbar")).toBe(false);
  await app.press("id:bottom-board");
  expect(app.texts("id:content")[0]).toContain("Board");
});

test("desktop width: sidebar + top tab bar, no bottom bar", async () => {
  const app = await open("./App.tsx", { width: 1200, height: 800, platform: "linux" });
  expect(app.shows("id:sidebar")).toBe(true);
  expect(app.shows("id:topbar")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
  await app.press("id:side-machines");
  expect(app.texts("id:content")[0]).toContain("Machines");
  expect(app.texts("id:topbar")[0]).toContain("Machines");
});

test("async Rust call resolves into the UI", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("text:hello, jonggrang");
});

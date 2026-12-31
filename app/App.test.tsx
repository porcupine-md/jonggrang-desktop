// `nsh test` runs this file headless with the `jonggrang-native` crate linked in.
import { expect, open, test } from "nsh/test";

test("phone width: bottom tabs", async () => {
  const app = await open("./App.tsx", { width: 390, height: 844 });
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:toolbar")).toBe(false);
});

test("desktop width: toolbar and sidebar", async () => {
  const app = await open("./App.tsx", { width: 1200, height: 800, platform: "linux" });
  expect(app.shows("id:toolbar")).toBe(true);
  expect(app.shows("id:sidebar")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
});

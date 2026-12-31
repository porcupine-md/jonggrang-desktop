// Phone Machines root: the settings gear sits beside the large title (one header
// line, no separate settings row above it). Kept apart from shell.test.tsx.
import { expect, open, test } from "nsh/test";

const ENTRY = "./shell.entry.tsx";

test("phone Machines: one settings gear, beside the large title, opens settings", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:bottom-machines");
  expect(app.shows("id:screen-machines")).toBe(true);
  expect(app.count("id:mobile-settings")).toBe(1);
  const title = app.layout("id:machines-title")!;
  const gear = app.layout("id:mobile-settings")!;
  expect(Math.abs(title.y + title.height / 2 - (gear.y + gear.height / 2))).toBeLessThan(4);
  await app.press("id:mobile-settings");
  await app.waitFor("text:Appearance");
});

// The shell over the mock store: breakpoints and navigation.
import { expect, open, test } from "nsh/test";

const ENTRY = "./shell.entry.tsx";

test("phone: bottom tabs, Machines when no machine is connected", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:toolbar")).toBe(false);
  expect(app.shows("id:screen-machines")).toBe(true);
  await app.press("id:bottom-board");
  expect(app.shows("id:screen-board")).toBe(true);
});

test("tablet: toolbar, overlay sidebar, no tab strip", async () => {
  const app = await open(ENTRY, { width: 800, height: 900, platform: "linux" });
  expect(app.shows("id:tablet")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:toolbar-sidebar");
  expect(app.shows("id:sidebar")).toBe(true);
  await app.press("id:side-inbox");
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:screen-inbox")).toBe(true);
});

test("desktop: sidebar tree, tabs, inspector, shortcuts", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  expect(app.shows("id:desktop")).toBe(true);
  expect(app.shows("id:sidebar")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
  expect(app.shows("id:screen-machines")).toBe(true);
  // Connect: Machines > Projects > Agents.
  await app.press("id:side-machine-devbox");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  expect(app.shows("id:screen-panes")).toBe(true);
  expect(app.texts("id:toolbar").join(" ")).toContain("app › worker-1");
  // Views open as tabs; the tab strip shows with two tabs.
  await app.keyboard.press("mod+shift+3");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.shows("id:tabstrip")).toBe(true);
  // Back returns to the agent.
  await app.press("id:toolbar-back");
  expect(app.shows("id:screen-panes")).toBe(true);
  // Inspector (docked at >= 1280).
  await app.keyboard.press("ctrl+alt+i");
  expect(app.texts("id:inspector").join(" ")).toContain("worker-1");
  // Sidebar toggle (Linux: Ctrl+Shift+B).
  await app.keyboard.press("ctrl+shift+b");
  expect(app.shows("id:sidebar")).toBe(false);
  // Palette.
  await app.keyboard.press("mod+k");
  expect(app.shows("id:palette")).toBe(true);
});

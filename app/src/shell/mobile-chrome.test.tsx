// Phone routes that draw their own header (Files, an agent's LivePane): no shell
// page header and no floating pill nav. Kept apart from shell.test.tsx.
import { expect, open, test } from "nsh/test";

const ENTRY = "./shell.entry.tsx";

test("phone Files: exactly one header (FilesScreen's), no pill nav; ‹ goes back and the nav returns", async () => {
  // A desktop platform at phone width: NavPage draws the app's `header` there.
  const app = await open(ENTRY, { width: 390, height: 844, platform: "linux" });
  await app.press("id:hook-connect");
  await app.press("id:bottom-machines");
  await app.waitFor("id:project-app");
  await app.press("id:project-app");
  await app.waitFor("id:project-files");
  expect(app.shows("id:bottombar")).toBe(true);
  await app.press("id:project-files");
  await app.waitFor("id:files-header");
  expect(app.count("id:files-header")).toBe(1);
  expect(app.shows("id:mobile-back")).toBe(false);
  expect(app.shows("id:mobile-search")).toBe(false);
  expect(app.shows("id:bottombar")).toBe(false);
  await app.press("id:files-back");
  await app.waitUntil(() => !app.shows("id:files-header"));
  expect(app.shows("id:bottombar")).toBe(true);
});

test("phone agent: the pill nav is hidden on the agent screen", async () => {
  const app = await open(ENTRY, { width: 390, height: 844, platform: "linux" });
  await app.press("id:hook-connect");
  await app.press("id:bottom-inbox");
  // The v4 inbox has no plain agent rows: open worker-1 from its needs-you toast.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  await app.press("id:app-toast-worker-1-open");
  await app.waitFor("id:live-header");
  expect(app.shows("id:bottombar")).toBe(false);
  await app.press("id:live-back");
  await app.waitUntil(() => app.shows("id:screen-inbox"));
  expect(app.shows("id:bottombar")).toBe(true);
});

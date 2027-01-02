// Phone chrome where the platform draws a system header (Android, iOS): a tab root has none and
// starts right under the status bar with its own large title (an empty system bar there was a
// ~105 pt band); a pushed page keeps the system header with the search button.
import { expect, open, test, type LayoutTreeNode } from "nsh/test";

const ENTRY = "./shell.entry.tsx";

function find(nodes: LayoutTreeNode[], pred: (n: LayoutTreeNode) => boolean): LayoutTreeNode | null {
  for (const n of nodes) {
    if (!n.hidden && pred(n)) return n;
    const hit = find(n.children, pred);
    if (hit) return hit;
  }
  return null;
}

test("android phone: tab root under the status bar with no system header; a pushed page gets one", async () => {
  const app = await open(ENTRY, { width: 390, height: 844, platform: "android", safeArea: { top: 24, bottom: 20 } });
  await app.press("id:hook-connect");
  await app.press("id:bottom-machines");
  await app.waitFor("id:project-app");
  const root = app.layoutTree();
  expect(find(root, (n) => n.type === "headerItem")).toBe(null);
  // The screen starts at the top, not below an empty 44-56 pt bar. (Headless, a page is its own
  // root view with no insets, so env(safe-area-inset-top) is 0 here; the device applies it: see
  // design/stable/android/header-band/after-machines.png.)
  expect(find(root, (n) => n.testID === "screen-machines")?.frame.y).toBeLessThan(24);
  await app.press("id:project-app");
  await app.waitFor("id:screen-machine-page");
  const pushed = app.layoutTree();
  const search = find(pushed, (n) => n.testID === "mobile-search");
  expect(search?.frame.y).toBe(24);
  // Content sits below the system header.
  expect(find(pushed, (n) => n.testID === "screen-machine-page")!.frame.y).toBeGreaterThan(24 + 40);
});

// Needs-you toasts (v6-inbox-polish, BB-10): bottom left above the sidebar footer, at most two, and gone when
// the Inbox (or the Board's trust banner) on screen already shows their item.
import { expect, open, test } from "nsh/test";
import type { NavItem } from "../screens";
import { nextToasts, shownOnScreen, stackMotion, TOAST_H, TOAST_MAX, TOAST_BOTTOM, isRealFinish, type AppToast } from "./Toasts";

const ENTRY = "./shell.entry.tsx";
const DESKTOP = { width: 1440, height: 900, platform: "linux" } as const;

const toast = (id: number, agent: string, tone: AppToast["tone"] = "amber"): AppToast => ({ id, agent, title: `${agent} needs you`, tone });

test("nextToasts: one per agent, at most two, newest kept; redundant needs-you toasts left out", () => {
  expect(TOAST_MAX).toBe(2);
  expect(stackMotion(TOAST_H).collapsedVisible).toBe(2);
  const three = nextToasts([toast(1, "a"), toast(2, "b")], [toast(3, "c")]);
  expect(three.map((t) => t.agent)).toEqual(["b", "c"]);
  // The same agent again replaces its toast.
  expect(nextToasts([toast(1, "a"), toast(2, "b")], [toast(3, "a")]).map((t) => t.id)).toEqual([2, 3]);
  // A needs-you toast the screen already shows is left out; a finished toast never is.
  const redundant = (t: AppToast) => t.agent === "a";
  expect(nextToasts([], [toast(1, "a"), toast(2, "b")], redundant).map((t) => t.agent)).toEqual(["b"]);
  expect(nextToasts([], [toast(1, "a", "blue")], redundant).map((t) => t.agent)).toEqual(["a"]);
});

test("shownOnScreen: the Inbox shows every needs-you item; the Board only the trust banner's agents", () => {
  const inbox: NavItem[] = [{ kind: "view", view: "inbox" }];
  const board: NavItem[] = [{ kind: "view", view: "board" }];
  expect(shownOnScreen("w1", inbox, [])).toBe(true);
  expect(shownOnScreen("w1", board, [])).toBe(false);
  expect(shownOnScreen("w1", board, ["w1"])).toBe(true);
  expect(shownOnScreen("w1", [{ kind: "view", view: "files" }], ["w1"])).toBe(false);
  expect(shownOnScreen("w1", [], ["w1"])).toBe(false);
});

test("isRealFinish: done only after working since the last finish (Trust all is not a finish, BB-10)", () => {
  expect(isRealFinish(true, "done")).toBe(true);
  expect(isRealFinish(false, "done")).toBe(false);
  expect(isRealFinish(true, "idle")).toBe(false);
});

test("desktop: toasts sit at the bottom left above the sidebar footer, clear of headers; none on the Inbox", async () => {
  const app = await open(ENTRY, DESKTOP);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  // On the Inbox the needs-you item is in the list: no toast over it.
  await app.press("id:side-inbox");
  await app.waitFor("id:screen-inbox");
  await app.press("id:hook-block-w1");
  await app.wait(500);
  expect(app.shows("id:app-toast-worker-1")).toBe(false);
  // On the Board a toast shows at the bottom left, clear of the header, banner row and column headers.
  await app.keyboard.press("mod+shift+b");
  await app.waitFor("id:screen-board");
  await app.press("id:hook-work-w2");
  await app.wait(300);
  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  const l = app.layout("id:app-toasts");
  expect(l).not.toBe(null);
  expect(l!.x).toBeLessThan(40);
  expect(l!.y).toBeGreaterThan(900 / 2);
  expect(l!.y + l!.height).toBeLessThanOrEqual(900 - TOAST_BOTTOM + 1);
  // The sidebar footer (machines, settings) stays uncovered.
  const footer = app.layout("id:side-footer")!;
  expect(l!.y + l!.height).toBeLessThanOrEqual(footer.y);
});

// Needs-you toasts (v6-inbox-polish, BB-10): inside the sidebar column above its footer (a band at
// the top of the main area when the sidebar is hidden), at most two, and gone when the Inbox (or the
// Board's trust banner) on screen already shows their item.
import { expect, open, test } from "nsh/test";
import type { NavItem } from "../screens";
import { nextToasts, shownOnScreen, stackMotion, TOAST_H, TOAST_MAX, TOAST_BOTTOM, isRealFinish, candiAgentToast, type AppToast } from "./Toasts";

const V50 = "./toasts.entry.tsx";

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
  // It stays inside the sidebar column.
  const side = app.layout("id:sidebar")!;
  expect(l!.x).toBeGreaterThanOrEqual(side.x);
  expect(l!.x + l!.width).toBeLessThanOrEqual(side.x + side.width);
});

test("desktop agent page: a toast stays left of the composer and the approval card's answers", async () => {
  const app = await open(V50, DESKTOP);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  await app.waitFor("id:approval-1");
  await app.waitFor("id:composer-box");
  await app.press("id:hook-work-w3");
  await app.wait(300);
  await app.press("id:hook-done-w3");
  await app.waitFor("id:app-toast-worker-3");
  const l = app.layout("id:app-toasts")!;
  const right = l.x + l.width;
  expect(right).toBeLessThanOrEqual(app.layout("id:composer-box")!.x);
  expect(right).toBeLessThanOrEqual(app.layout("id:approval-1")!.x);
  expect(right).toBeLessThanOrEqual(app.layout("id:sidebar")!.x + app.layout("id:sidebar")!.width);
});

test("desktop, sidebar hidden: toasts are a band at the top of the main area, over no control", async () => {
  const app = await open(V50, DESKTOP);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  await app.waitFor("id:approval-1");
  await app.press("id:hook-hide-sidebar");
  await app.waitFor("id:show-sidebar");
  const headerBefore = app.layout("id:workspace-header")!;
  await app.press("id:hook-work-w3");
  await app.wait(300);
  await app.press("id:hook-done-w3");
  await app.waitFor("id:app-toast-worker-3");
  const band = app.layout("id:app-toasts")!;
  const main = app.layout("id:desktop-main")!;
  expect(band.y).toBeLessThan(main.y + 4);
  // In the flow: the view starts below the band instead of under it.
  const header = app.layout("id:workspace-header")!;
  expect(header.y).toBeGreaterThanOrEqual(band.y + band.height - 1);
  expect(header.y).toBeGreaterThan(headerBefore.y);
  // The Show sidebar button stays clear of the toast's title and buttons.
  const title = app.layout("id:app-toast-worker-3-body")!;
  const show = app.layout("id:show-sidebar")!;
  expect(title.x).toBeGreaterThanOrEqual(show.x + show.width);
  await app.press("id:app-toast-worker-3-open");
  await app.waitUntil(() => !app.shows("id:app-toast-worker-3"));
});

test("candiAgentToast: candi's own toasts (0.53 host.notify source candi) name the agent by its pane", () => {
  const agents = [{ name: "worker-1", pane: "w1:p2" }, { name: "worker-3", pane: "main/w1:p4" }, { name: "lead", pane: null }];
  const ev = (raw: Record<string, unknown>) => ({ type: "host" as const, what: "notify", raw });
  expect(candiAgentToast(ev({ source: "candi", toast: "finished", pane: "w1:p2" }), agents)).toEqual({ agent: "worker-1", toast: "finished" });
  // A session-qualified store pane matches candi's bare id.
  expect(candiAgentToast(ev({ source: "candi", toast: "needs_attention", pane: "w1:p4" }), agents)).toEqual({ agent: "worker-3", toast: "needs_attention" });
  // The notify tool's toasts, toasts about no pane or an unknown one, and other events say nothing.
  expect(candiAgentToast(ev({ source: "notify", toast: "finished", pane: "w1:p2" }), agents)).toBeNull();
  expect(candiAgentToast(ev({ source: "candi", title: "config reloaded" }), agents)).toBeNull();
  expect(candiAgentToast(ev({ source: "candi", toast: "finished", pane: "w9:p9" }), agents)).toBeNull();
  expect(candiAgentToast({ type: "host", what: "seen", raw: { source: "candi", toast: "finished", pane: "w1:p2" } }, agents)).toBeNull();
});

test("desktop: candi's finished toast raises the app toast; the status guess then stops (0.53)", async () => {
  const app = await open(V50, DESKTOP);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:hook-candi-done-w3");
  await app.waitFor("id:app-toast-worker-3");
  expect(app.texts("id:app-toast-worker-3-body").join(" ")).toContain("worker-3 finished");
  await app.press("id:app-toast-worker-3-close");
  await app.waitUntil(() => !app.shows("id:app-toast-worker-3"));
  // A status change alone no longer raises a finished toast: candi's toast is the source now.
  await app.press("id:hook-work-w3");
  await app.wait(300);
  await app.press("id:hook-done-w3");
  await app.wait(500);
  expect(app.shows("id:app-toast-worker-3")).toBe(false);
});

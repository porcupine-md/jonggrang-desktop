// The shell over the mock store: breakpoints and navigation.
import { expect, open, test } from "nsh/test";
import type { Agent, AgentView, Pane, Store } from "../store";
import { boardAgentStatus } from "../screens/board/model";
import { agentStatusOf } from "../screens/machines/model";
import { paneStatus as paneHeaderStatus } from "../screens/panes/model";
import { agentAge, agentEntries, idleActivity } from "./status";
import { stackMotion, TOAST_GAP, TOAST_H, ERROR_TOAST_H } from "./Toasts";
import { backgroundLine } from "../screens/machines/MachinesScreen";
import { activityTone, KNOWN_SPACES_KEY, shortPath, SIDEBAR_WIDTH, sortAgentViews } from "./Sidebar";
import { LAST_OPENED_KEY, LAST_VIEW_KEY, parseLastOpened, parseLastView } from "./lastOpened";
import { keyFallbacks, needsKeyFallback } from "./menu";

const ENTRY = "./shell.entry.tsx";

test("phone: floating pill tabs (Inbox, Machines), settings button, Machines when no machine is connected", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:toolbar")).toBe(false);
  expect(app.shows("id:screen-machines")).toBe(true);
  // Only Inbox and Machines are top-level; Board and Files come from a project.
  expect(app.shows("id:bottom-board")).toBe(false);
  expect(app.shows("id:bottom-files")).toBe(false);
  // The bar floats: it does not span the screen width.
  const bar = app.layout("id:bottombar")!;
  expect(bar.width).toBeLessThan(390 - 40);
  await app.press("id:bottom-inbox");
  expect(app.shows("id:screen-inbox")).toBe(true);
  await app.press("id:bottom-machines");
  expect(app.shows("id:screen-machines")).toBe(true);
  await app.press("id:mobile-settings");
  await app.waitFor("text:Appearance");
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

test("desktop: first run until a project is entered, then the v4 sidebar; no top bar or tab chips", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  // Nothing connected: First run, full window, no sidebar.
  expect(app.shows("id:desktop-firstrun")).toBe(true);
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:bottombar")).toBe(false);
  // Connecting alone keeps First run (its checklist decides when to Open app).
  await app.press("id:hook-connect-only");
  await new Promise((r) => setTimeout(r, 100));
  expect(app.shows("id:desktop-firstrun")).toBe(true);
  // Entered: the sidebar, with no toolbar, tab strip or status bar.
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  expect(app.shows("id:desktop")).toBe(true);
  expect(app.shows("id:toolbar")).toBe(false);
  expect(app.shows("id:tabstrip")).toBe(false);
  expect(app.shows("id:statusbar")).toBe(false);
  // Project switcher: project, machine › path · branch.
  expect(app.texts("id:side-switcher-project").join(" ")).toContain("app");
  await app.waitUntil(() => app.texts("id:side-switcher-where").join(" ").startsWith("devbox ›"));
  // Footer: connection dot, machine, transport.
  expect(app.texts("id:side-footer").join(" ")).toContain("devbox");
  expect(app.viewStyle("id:side-conn-dot") !== null).toBe(true);
  // An agent row opens its view in place.
  await app.press("id:side-agent-worker-1");
  expect(app.shows("id:screen-panes")).toBe(true);
  await app.press("id:side-board");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.shows("id:screen-panes")).toBe(false);
  // Back returns to the agent.
  await app.keyboard.press("alt+left");
  expect(app.shows("id:screen-panes")).toBe(true);
  // Inspector (docked at >= 1280).
  await app.keyboard.press("ctrl+alt+i");
  expect(app.texts("id:inspector").join(" ")).toContain("worker-1");
  // Sidebar toggle (Linux: Ctrl+Alt+B; Ctrl+Shift+B is the Board); a small button in the main area brings it back.
  await app.keyboard.press("ctrl+alt+b");
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:show-sidebar");
  expect(app.shows("id:sidebar")).toBe(true);
  // Palette from the sidebar's search and the shortcut.
  await app.press("id:side-search");
  await app.waitFor("id:goto");
});

test("desktop: dropping the connection goes back to First run; offline keeps the last data under a banner", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  expect(app.shows("id:reconnect-banner")).toBe(false);
  await app.press("id:hook-disconnect");
  await app.waitFor("id:desktop-firstrun");
  expect(app.shows("id:sidebar")).toBe(false);
});

test("desktop: v6 F13 keys: ⌘⇧B/A/I views, ⌘1… agents, Ctrl+Tab cycles agents", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.keyboard.press("mod+shift+b");
  expect(app.shows("id:screen-board")).toBe(true);
  await app.keyboard.press("mod+shift+i");
  expect(app.shows("id:screen-inbox")).toBe(true);
  // ⌘⇧A: the first agent (no agent looked at yet).
  await app.keyboard.press("mod+shift+a");
  expect(app.shows("id:screen-panes")).toBe(true);
  const rows = () =>
    ["lead", "worker-1", "worker-2", "worker-3", "worker-4", "reviewer"]
      .filter((n) => app.shows(`id:side-agent-${n}`))
      .sort((a, b) => app.layout(`id:side-agent-${a}`)!.y - app.layout(`id:side-agent-${b}`)!.y);
  const order = rows();
  expect(order.length).toBeGreaterThan(1);
  // ⌘2: the second agent row (agents are numbered from 1, like the sidebar's rows).
  await app.keyboard.press("mod+2");
  await app.keyboard.press("ctrl+alt+i");
  await app.waitUntil(() => app.texts("id:inspector").join(" ").includes(order[1]));
  // Ctrl+Tab: the next one.
  await app.keyboard.press("ctrl+tab");
  await app.waitUntil(() => app.texts("id:inspector").join(" ").includes(order[2 % order.length]));
  // No "Agents" nav row: the count sits in the Agents section header.
  expect(app.shows("id:side-agents")).toBe(false);
  expect(app.texts("id:side-agents-count")).toEqual([String(order.length)]);
  // ⌘⇧A from another view reopens the last-opened agent; only its row is highlighted.
  const last = order[2 % order.length];
  await app.keyboard.press("mod+shift+b");
  expect(app.shows("id:screen-board")).toBe(true);
  await app.keyboard.press("mod+shift+a");
  await app.waitUntil(() => app.accessibility(`id:side-agent-${last}`)?.selected === true);
  expect(order.filter((n) => app.accessibility(`id:side-agent-${n}`)?.selected)).toEqual([last]);
});

test("desktop: overlays palette lists tasks, menu commands and opens as split", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-search");
  await app.waitFor("id:goto");
  const t = app.texts("id:goto").join(" ");
  for (const s of ["worker-1", "login-form", "COMMANDS", "AGENTS", "TASKS"]) expect(t).toContain(s);
  await app.press("id:goto >> text:worker-1");
  await app.waitFor("id:goto", { state: "gone" });
  expect(app.shows("id:screen-panes")).toBe(true);

  // '>' scopes to commands: the shell's menu, with Linux shortcuts.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
  await app.type("id:goto", ">");
  const cmds = app.texts("id:goto").join(" ");
  expect(cmds).toContain("Toggle Inspector");
  expect(cmds).toContain("Ctrl+Alt+I");
  expect(cmds).not.toContain("login-form");
  // Choosing a command runs it.
  await app.press("id:goto >> text:Toggle Inspector");
  await app.waitFor("id:goto", { state: "gone" });
  await app.waitUntil(() => app.texts("id:inspector").join(" ").includes("worker-1"));

  // ⌘⏎ opens the selection beside the current one.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
  await app.type("id:goto", "@worker-2");
  await app.waitUntil(() => !app.texts("id:goto").join(" ").includes("worker-1"));
  await new Promise((r) => setTimeout(r, 50));
  await app.keyboard.press("mod+enter");
  await app.waitFor("id:splits");

  // Go to Agent… (mod+p) pre-fills '@': agents only.
  await app.keyboard.press("mod+p");
  await app.waitFor("id:goto");
  const agents = app.texts("id:goto").join(" ");
  expect(agents).toContain("worker-1");
  expect(agents).not.toContain("TASKS");
  expect(agents).not.toContain("COMMANDS");
});

test("desktop: keyboard shortcuts sheet from the shortcut and the palette", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.keyboard.press("ctrl+shift+/");
  await app.waitFor("id:shortcuts-list");
  // The §4 keymap (menu.ts keymap()), in three columns.
  expect(app.texts("id:shortcut-views").join(" ")).toContain("Ctrl+Shift+B");
  expect(app.texts("id:shortcut-agent").join(" ")).toContain("Ctrl+1");
  expect(app.texts("id:shortcut-palette").join(" ")).toContain("Ctrl+K");
  expect(app.shows("id:shortcuts-col-3")).toBe(true);
  expect(app.texts("id:shortcuts-toggle").join(" ")).toContain("Ctrl+Shift+/");
  // ⌘/ toggles it.
  await app.keyboard.press("ctrl+shift+/");
  await app.waitFor("id:shortcuts-list", { state: "gone" });
});

test("Linux key fallbacks: shifted punctuation gets a keymap binding beside the menu accelerator; macOS none", () => {
  expect(needsKeyFallback("ctrl+shift+/", false)).toBe(true);
  expect(needsKeyFallback("ctrl+shift+3", false)).toBe(true);
  expect(needsKeyFallback("ctrl+shift+plus", false)).toBe(true);
  expect(needsKeyFallback("ctrl+shift+b", false)).toBe(false);
  expect(needsKeyFallback("ctrl+/", false)).toBe(false);
  expect(needsKeyFallback("ctrl+\\", false)).toBe(false);
  expect(needsKeyFallback("ctrl+shift+tab", false)).toBe(false);
  expect(needsKeyFallback("mod+shift+/", true)).toBe(false);
  let opened = 0;
  let split = 0;
  let disabled = true;
  const menu = () => [
    { label: "View", submenu: [{ label: "Split", shortcut: "ctrl+shift+/", disabled, onSelect: () => (split += 1) }] },
    { label: "Help", submenu: [{ label: "Keyboard Shortcuts", shortcut: "ctrl+shift+/", onSelect: () => (opened += 1) }] },
  ];
  const linux = keyFallbacks(menu, { shortcuts: () => (opened += 10) }, false);
  expect(Object.keys(linux).sort()).toEqual(["ctrl+shift+/", "mod+/"]);
  // The first enabled item with the shortcut, looked up when the key is pressed.
  linux["ctrl+shift+/"]();
  expect([opened, split]).toEqual([1, 0]);
  disabled = false;
  linux["ctrl+shift+/"]();
  expect([opened, split]).toEqual([1, 1]);
  linux["mod+/"]();
  expect(opened).toBe(11);
  expect(Object.keys(keyFallbacks(menu, { shortcuts: () => {} }, true))).toEqual([]);
});

test("desktop: Ctrl+/ also opens the shortcut sheet; Ctrl+\\ splits (the palette picks the agent)", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.keyboard.press("ctrl+/");
  await app.waitFor("id:shortcuts-list");
  expect(app.texts("id:shortcut-split").join(" ")).toMatch(/(Ctrl\+|⌘)\\/);
  await app.keyboard.press("ctrl+/");
  await app.waitFor("id:shortcuts-list", { state: "gone" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  await app.keyboard.press("ctrl+\\");
  await app.waitFor("id:goto");
});

test("desktop: the open project's failing refresh shows a stale banner over greyed data; it clears on success", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  expect(app.shows("id:stale-banner")).toBe(false);
  await app.press("id:hook-team-fail");
  await app.waitFor("id:stale-banner");
  expect(app.texts("id:stale-banner-label").join(" ")).toContain("Can't refresh app: team_status failed: db locked");
  expect(app.viewStyle("id:desktop-content")?.opacity).toBeLessThan(1);
  // Retry while it still fails keeps it; once team_status answers, Retry clears it.
  await app.press("id:stale-retry");
  expect(app.shows("id:stale-banner")).toBe(true);
  await app.press("id:hook-team-ok");
  await app.press("id:stale-retry");
  await app.waitFor("id:stale-banner", { state: "gone" });
  expect(app.viewStyle("id:desktop-content")?.opacity ?? 1).toBe(1);
});

test("desktop: right-click a sidebar agent row opens its context menu", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.rightClick("id:side-agent-worker-1");
  await app.waitFor("text:Open as Split");
  const labels = app.texts().join(" ");
  for (const s of ["Open in New Tab", "Show in Inspector", "Copy Pane ID"]) expect(labels).toContain(s);
  await app.press("text:Show in Inspector");
  await app.waitUntil(() => app.texts("id:inspector").join(" ").includes("worker-1"));
});

test("desktop: needs-you and done toasts on any screen", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  // Away from the Inbox: the Board.
  await app.keyboard.press("mod+shift+b");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.shows("id:screen-inbox")).toBe(false);

  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  expect(app.texts("id:app-toast-worker-1").join(" ")).toContain("worker-1 needs you");
  // Amber, not red: the toast is a v3 Banner (red is only for failures). In the sidebar column it is
  // too narrow for the "Needs you" pill as well as the title, Open and close: the title says it.
  expect(app.texts("id:app-toast-worker-1").join(" ")).not.toContain("Needs you");

  await app.press("id:hook-work-w2");
  await app.wait(300);
  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  expect(app.texts("id:app-toast-worker-2").join(" ")).toContain("worker-2 finished");
  expect(app.texts("id:app-toast-worker-2").join(" ")).not.toContain("Needs you");
  await app.press("id:app-toast-worker-2-close");
  expect(app.shows("id:app-toast-worker-2")).toBe(false);

  // Clicking a toast opens that agent's view.
  await app.press("id:app-toast-worker-1-body");
  expect(app.shows("id:app-toast-worker-1")).toBe(false);
  expect(app.shows("id:screen-panes")).toBe(true);
});

test("phone: toast over any tab, red count on the Inbox tab (no done chip)", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:hook-connect");
  await app.press("id:bottom-machines");
  await app.waitUntil(() => app.shows("id:screen-machines"));
  await app.press("id:hook-work-w2");
  await app.wait(300);
  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  expect(app.shows("id:bottom-inbox-done")).toBe(false);
  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  await app.waitFor("id:bottom-inbox-badge");
  expect(app.texts("id:bottom-inbox-badge").join("")).toBe("1");
  await app.press("id:app-toast-worker-1-open");
  expect(app.shows("id:screen-panes")).toBe(true);
});

test("desktop: a failed action shows an error toast on any screen; dedupes; dismiss clears lastError", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-inbox");
  expect(app.shows("id:screen-inbox")).toBe(true);

  await app.press("id:hook-fail");
  await app.waitFor("id:error-toasts");
  const text = () => app.texts("id:error-toasts").join(" ");
  expect(text()).toContain("Refused by the host: denied by policy");
  expect(text()).not.toContain("[refused]");
  expect(text()).not.toContain("pane_send");

  // The same error again: still one toast. A different one stacks.
  await app.press("id:hook-fail");
  await app.press("id:hook-fail-2");
  await app.waitUntil(() => text().includes("Not found: no pane w9:p9"));
  expect(text().split("denied by policy").length - 1).toBe(1);

  // Dismissing the current error's toast (the newest, on top) clears lastError.
  await app.press("label:Dismiss error >> nth=1");
  await app.waitUntil(() => !text().includes("Not found"));
  expect(text()).toContain("denied by policy");
  await app.press("id:hook-error-state");
  expect(app.texts("id:hook-calls").join("")).toBe("none");
  await app.press("label:Dismiss error");
  await app.waitFor("id:error-toasts", { state: "gone" });

  // Cleared, so the same error raises a toast again. The board no longer shows its own copy.
  await app.press("id:hook-fail-2");
  await app.waitUntil(() => text().includes("Not found"));
  await app.keyboard.press("mod+shift+b");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.shows("id:board-error")).toBe(false);
  expect(app.texts("id:screen-board").join(" ")).not.toContain("Not found");
});

test("phone: error toast sits above the tab bar", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:hook-connect");
  await app.press("id:bottom-machines");
  await app.press("id:hook-fail");
  await app.waitFor("id:error-toasts");
  const toast = app.layout("id:error-toasts")!;
  const bar = app.layout("id:bottombar")!;
  expect(toast.y + toast.height).toBeLessThan(bar.y + 1);
  expect(app.texts("id:error-toasts").join(" ")).toContain("Refused by the host");
});

test("resize: the layout follows the window both ways (desktop, tablet, phone)", async () => {
  const app = await open(ENTRY, { width: 390, height: 844, platform: "linux" });
  expect(app.shows("id:bottombar")).toBe(true);
  await app.setViewport(1440, 900);
  // Nothing entered yet: the desktop is First run.
  expect(app.shows("id:desktop-firstrun")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
  await app.press("id:hook-connect");
  await app.waitFor("id:desktop");
  await app.setViewport(800, 900);
  expect(app.shows("id:tablet")).toBe(true);
  expect(app.shows("id:desktop")).toBe(false);
  await app.setViewport(390, 844);
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:tablet")).toBe(false);
  expect(app.shows("id:desktop")).toBe(false);
  await app.setViewport(1440, 900);
  expect(app.shows("id:desktop")).toBe(true);
  // What the desktop shows carries over to the phone and back.
  await app.press("id:side-inbox");
  expect(app.shows("id:screen-inbox")).toBe(true);
  await app.setViewport(390, 844);
  expect(app.shows("id:bottombar")).toBe(true);
  expect(app.shows("id:desktop")).toBe(false);
  expect(app.shows("id:screen-inbox")).toBe(true);
  await app.setViewport(1440, 900);
  expect(app.shows("id:desktop")).toBe(true);
  expect(app.shows("id:screen-inbox")).toBe(true);
});

test("desktop: no candi tab chips; opening items replaces the view instead of piling up tabs", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  await app.press("id:side-board");
  await app.press("id:side-agent-worker-2");
  expect(app.shows("id:tabstrip")).toBe(false);
  expect(app.shows("id:host-tabs")).toBe(false);
  expect(app.count("id:screen-panes")).toBe(1);
  expect(app.shows("id:screen-board")).toBe(false);
  // Close Tab has nothing to close on the v4 desktop: the menu keeps it disabled.
  await app.keyboard.press("mod+w");
  expect(app.shows("id:screen-panes")).toBe(true);
});

test("phone: one pane at a time; LivePane's pane grid lists its tab's panes in tree order", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:hook-connect");
  await app.press("id:bottom-inbox");
  // The v4 inbox has no plain agent rows: open worker-1 from its needs-you toast.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  await app.press("id:app-toast-worker-1-open");
  await app.waitFor("id:live-map");
  await app.press("id:live-map");
  await app.waitFor("id:map-w1-p3");
  // The sheet's own testID is not visible to nsh/test: read the screen after its title.
  const all = app.texts();
  const order = all.slice(all.indexOf("Panes in this tab")).join("\n");
  expect(order.indexOf("lead")).toBeGreaterThan(-1);
  expect(order.indexOf("lead")).toBeLessThan(order.indexOf("worker-1"));
  expect(order.indexOf("worker-1")).toBeLessThan(order.indexOf("worker-2"));
  // A tap swaps the one pane shown; no desktop toolbar or split.
  await app.press("id:map-w1-p3");
  await app.waitUntil(() => app.texts("id:live-name").join("").includes("worker-2"));
  expect(app.count("id:live-header")).toBe(1);
  expect(app.shows("id:toolbar")).toBe(false);
  expect(app.shows("id:hpane-w1-p1")).toBe(false);
});

test("phone: an agent route has exactly one header (LivePane's), and its ‹ goes back", async () => {
  // A desktop platform at phone width: NavPage draws the app's `header` there,
  // so a second (shell) header would be on screen too.
  const app = await open(ENTRY, { width: 390, height: 844, platform: "linux" });
  await app.press("id:hook-connect");
  await app.press("id:bottom-inbox");
  // The v4 inbox has no plain agent rows: open worker-1 from its needs-you toast.
  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  await app.press("id:app-toast-worker-1-open");
  await app.waitFor("id:live-header");
  expect(app.count("id:live-header")).toBe(1);
  expect(app.shows("id:mobile-back")).toBe(false);
  expect(app.shows("id:mobile-search")).toBe(false);
  expect(app.shows("id:mobile-panes")).toBe(false);
  await app.press("id:live-back");
  await app.waitUntil(() => app.shows("id:screen-inbox"));
  expect(app.shows("id:live-header")).toBe(false);
});

test("one agent + pane: sidebar, board strip, machine page and pane header agree", () => {
  const ps = (state: string, source: string, seen = true) => ({ state, source, seen });
  const cases: { pane: Pane; team: string; want: string }[] = [
    // Seen done: the host's unseen flag says idle (the bare agent status said done).
    { pane: { id: "p1", focused: false, agent: { name: "w", status: "done" }, program_status: ps("done", "agent"), unseen: false }, team: "idle", want: "idle" },
    // Unseen done stays done.
    { pane: { id: "p1", focused: false, agent: { name: "w", status: "done" }, program_status: ps("done", "agent", false), unseen: true }, team: "idle", want: "done" },
    // OSC 7501 blocked beats the pane agent's "working".
    { pane: { id: "p1", focused: false, agent: { name: "w", status: "working" }, program_status: ps("blocked", "osc7501") }, team: "working", want: "blocked" },
    // Foreground process working, no agent status yet.
    { pane: { id: "p1", focused: false, agent: { name: "w" }, program_status: ps("working", "process") }, team: "", want: "working" },
    // Team stopped is final.
    { pane: { id: "p1", focused: false, agent: { name: "w", status: "working" } }, team: "stopped", want: "idle" },
  ];
  for (const c of cases) {
    const agent: Agent = { id: "a1", name: "w", status: c.team };
    const store = { agents: () => [agent], panes: () => [c.pane] } as unknown as Store;
    const got = {
      sidebar: agentEntries(store)[0].status,
      board: boardAgentStatus([c.pane], agent),
      machine: agentStatusOf(agent.status, c.pane),
      header: paneHeaderStatus(c.pane, agent),
    };
    expect(got).toEqual({ sidebar: c.want, board: c.want, machine: c.want, header: c.want });
  }
});

test("agent age: team_status last_seen is Unix seconds (ms also accepted)", () => {
  const now = 1_798_747_516_000;
  const nowS = now / 1000;
  const agent = (last_seen: unknown) => ({ name: "w", last_seen }) as unknown as Agent;
  expect(agentAge(agent(nowS - 240), now)).toBe("4m");
  expect(agentAge(agent(nowS - 2 * 3600), now)).toBe("2h");
  expect(agentAge(agent(nowS - 5), now)).toBe("now");
  expect(agentAge(agent(now - 240_000), now)).toBe("4m");
  expect(agentAge(agent(undefined), now)).toBe("");
  expect(agentAge(agent(0), now)).toBe("");
});

test("desktop sidebar: project switcher lists machines › projects, idle ones under More; offline machines list known projects", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-second-space");
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  expect(app.layout("id:sidebar")!.width).toBe(SIDEBAR_WIDTH);
  // The list is folded into the switcher.
  expect(app.shows("id:side-machine-mac-mini")).toBe(false);
  await app.press("id:side-switcher");
  await app.waitFor("id:side-machine-mac-mini");
  // Every project row has its right-aligned meta (api has one agent pane).
  await app.waitFor("id:side-project-api");
  await app.waitUntil(() => app.texts("id:side-project-api").join(" ").includes("1"));
  expect(app.texts("id:side-project-app").join(" ")).toMatch(/\d/);
  expect(app.shows("id:side-known-mac-mini-app")).toBe(false);
  // Connect mac-mini: devbox is now offline and lists the projects seen on it, "no agents".
  await app.press("id:side-machine-mac-mini");
  await app.waitFor("id:side-more-devbox");
  expect(app.texts("id:side-more-devbox").join(" ")).toContain("Seen before (2)");
  await app.press("id:side-more-devbox");
  await app.waitFor("id:side-known-devbox-app");
  expect(app.texts("id:side-known-devbox-app").join(" ")).toContain("no agents");
  // Kept in Storage for the next run.
  await app.waitUntil(() => (app.storage()[KNOWN_SPACES_KEY] ?? "").includes("devbox"));
  expect(JSON.parse(app.storage()[KNOWN_SPACES_KEY]).devbox.map((p: { name: string }) => p.name)).toEqual(["app", "api"]);
});

test("desktop sidebar: agent rows show task id, §2 mark and an activity line; Inbox has the amber attention count", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  expect(app.texts("id:side-agent-worker-1-task").join(" ")).toContain("login-form");
  expect(app.shows("id:side-agent-worker-1-status")).toBe(true);
  expect(app.texts("id:side-agent-worker-1-activity").join(" ").length).toBeGreaterThan(0);
  // A non-worker shows its role.
  expect(app.texts("id:side-agent-lead-task").join(" ")).toContain("lead");
  await app.waitFor("id:side-inbox-count");
  expect(Number(app.texts("id:side-inbox-count").join(""))).toBeGreaterThan(0);
});

test("desktop sidebar: idle agent rows stay readable (not faded with opacity)", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-lead");
  expect(app.viewStyle("id:side-agent-lead")!.effectiveOpacity).toBe(1);
});

test("sidebar helpers: agent order, path, activity tone", () => {
  const v = (name: string, state: AgentView["state"], role: string | null = "worker") => ({ id: name, name, state, role }) as AgentView;
  // Stable (v6 F5): lead, workers by name (worker-2 before worker-10), reviewers last; state never moves a row.
  const team = [v("worker-10", "needs-you"), v("rev", "failed", "reviewer"), v("worker-2", "idle"), v("lead", "working", "lead"), v("worker-1", "failed")];
  expect(sortAgentViews(team).map((x) => x.name)).toEqual(["lead", "worker-1", "worker-2", "worker-10", "rev"]);
  const flipped = team.map((x) => ({ ...x, state: x.state === "idle" ? "needs-you" : "idle" }) as AgentView);
  expect(sortAgentViews(flipped).map((x) => x.name)).toEqual(["lead", "worker-1", "worker-2", "worker-10", "rev"]);
  expect(shortPath("/home/me/code/app")).toBe("~/code/app");
  expect(shortPath("/Users/me")).toBe("~");
  expect(shortPath("/srv/app")).toBe("/srv/app");
  expect(activityTone("needs-you")).toBe("amber");
  expect(activityTone("failed")).toBe("red");
  expect(activityTone("working")).toBe("faint");
});

test("desktop sidebar: agents keep a stable order (needs you / failed first, then by name) as statuses change", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  const names = ["lead", "worker-1", "worker-2"];
  const order = () => [...names].sort((a, b) => app.layout(`id:side-agent-${a}`)!.y - app.layout(`id:side-agent-${b}`)!.y);
  const before = order();
  // worker-2 finishes: done does not move it.
  await app.press("id:hook-work-w2");
  await app.wait(300);
  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  expect(order()).toEqual(before);
});

test("desktop sidebar: the switcher shows the current branch on any screen", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-inbox");
  await app.waitUntil(() => app.texts("id:side-switcher-where").join(" ").includes("main"));
});


test("desktop: an app split renders the v4 workspace; its task chip opens the task drawer", async () => {
  const app = await open(ENTRY, { width: 1600, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  await app.waitFor("id:agent-workspace");
  // ⌘⏎ in the palette opens worker-2 beside worker-1: both splits are v4 workspaces.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
  await app.type("id:goto", "@worker-2");
  await app.waitUntil(() => !app.texts("id:goto").join(" ").includes("worker-1"));
  await new Promise((r) => setTimeout(r, 50));
  await app.keyboard.press("mod+enter");
  await app.waitFor("id:splits");
  await app.waitFor("id:split-0 >> id:workspace-header");
  await app.waitFor("id:split-1 >> id:workspace-header");
  expect(app.shows("id:splits >> id:agent-view")).toBe(false);
  // worker-1's task chip opens the drawer (not the inspector).
  await app.waitFor("id:split-0 >> id:workspace-task");
  await app.press("id:split-0 >> id:workspace-task");
  await app.waitFor("id:task-drawer");
  const id = app.texts("id:drawer-id").join("");
  expect(id.length).toBeGreaterThan(0);
  expect(app.texts("id:split-0 >> id:workspace-task").join(" ")).toContain(id);
  expect(app.shows("id:inspector")).toBe(false);
});

test("desktop: a host split keeps the one-line v3 agent view", async () => {
  const app = await open(ENTRY, { width: 1600, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:hook-open-host");
  await app.waitFor("id:host-tab-view");
  await app.waitFor("id:hpane-w1-p2");
  expect(app.shows("id:host-tab-view >> id:agent-workspace")).toBe(false);
  await app.waitFor("id:hpane-w1-p2 >> id:agent-view");
});

test("desktop relaunch: the last project's checks pass → straight into the app, no First run", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux", storage: { [LAST_OPENED_KEY]: JSON.stringify({ machine: "devbox", project: "app" }) } });
  await app.waitFor("id:side-agent-worker-1");
  expect(app.shows("id:desktop")).toBe(true);
  expect(app.shows("id:desktop-firstrun")).toBe(false);
  expect(app.shows("id:screen-board")).toBe(true);
});

test("desktop relaunch: a failing check falls back to First run with the reason; Connect another machine reaches it too", async () => {
  // The project is gone from the machine.
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux", storage: { [LAST_OPENED_KEY]: JSON.stringify({ machine: "devbox", project: "gone" }) } });
  await app.waitFor("id:firstrun-notice");
  expect(app.shows("id:desktop-firstrun")).toBe(true);
  expect(app.texts("id:firstrun-notice").join(" ")).toContain("gone is not on devbox anymore");
  // The checks are devbox's (no second dial of This computer); the project step waits for a pick.
  expect(app.texts("id:firstrun-checks-host").join(" ")).toContain("devbox");
  await app.waitFor("id:firstrun-project-app");
  // Open app enters, remembers devbox/app, and the switcher's Connect another machine goes back.
  await app.press("id:firstrun-open");
  await app.waitFor("id:side-agent-worker-1");
  await app.waitUntil(() => parseLastOpened(app.storage()[LAST_OPENED_KEY])?.project === "app");
  expect(parseLastOpened(app.storage()[LAST_OPENED_KEY])!.machine).toBe("devbox");
  await app.press("id:side-switcher");
  await app.press("id:side-connect-another");
  await app.waitFor("id:desktop-firstrun");
  expect(app.shows("id:firstrun-notice")).toBe(false);
  expect(app.texts("id:firstrun-checks-host").join(" ")).toContain("devbox");
});

test("desktop relaunch: a machine that is no longer saved falls back to First run; first launch shows First run", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux", storage: { [LAST_OPENED_KEY]: JSON.stringify({ machine: "old-box", project: "app" }) } });
  await app.waitFor("id:firstrun-notice", { timeout: 8000 });
  expect(app.texts("id:firstrun-notice").join(" ")).toContain("old-box is no longer a saved machine");
  const fresh = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await fresh.waitFor("id:desktop-firstrun");
  expect(fresh.shows("id:firstrun-notice")).toBe(false);
  expect(parseLastOpened("{bad")).toBe(null);
});

test("v5 open items 4 and 7: idle worker line, toasts never overlap, the quiet background line", () => {
  expect(idleActivity("idle", "worker", null)).toBe("Idle · no task");
  expect(idleActivity("idle", "worker", { id: "t1" })).toBe("Idle");
  // Collapsed layers sit a whole toast plus a gap apart, full width, all shown.
  for (const h of [TOAST_H, ERROR_TOAST_H]) {
    const m = stackMotion(h);
    expect(m.collapsedPeek).toBe(h + TOAST_GAP);
    expect(m.collapsedScaleStep).toBe(0);
  }
  const now = 10_000_000;
  // A plain message (not one errors.ts rewrites, as it does "candi is not running" since v6-session-scope).
  expect(backgroundLine({ text: "pane stream lagged", at: now, count: 1 }, now)).toBe("Background: pane stream lagged · now");
  expect(backgroundLine({ text: "pane stream lagged", at: now - 180_000, count: 3 }, now)).toBe("Background: pane stream lagged · 3× · 3m");
});

test("BB-09: Settings opens from Ctrl+, the palette, the ≡ menu and the sidebar footer", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  const back = async () => {
    await app.keyboard.press("mod+shift+b");
    await app.waitFor("id:screen-board");
    expect(app.shows("id:screen-machines")).toBe(false);
  };
  await back();
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
  await app.type("id:goto", "settings");
  await app.press("id:goto >> text:Settings…");
  await app.waitFor("id:screen-machines");
  // ≡: the popup menu carries Settings… (where no menu can show, ≡ opens Settings itself).
  await back();
  await app.press("id:side-menu");
  expect((app.menu() ?? []).map((m) => m.label)).toContain("File > Settings…");
  await app.chooseMenuItem("File > Settings…");
  await app.waitFor("id:screen-machines");
  await back();
  await app.press("id:side-footer-machines");
  await app.waitFor("id:screen-machines");
  expect(app.shows("id:machines-theme")).toBe(true);
  await back();
  await app.keyboard.press("mod+,");
  await app.waitFor("id:screen-machines");
});

test("BB-10: no finished toast for an agent that never worked (leaving a prompt is not a finish)", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.keyboard.press("mod+shift+b");
  await app.waitFor("id:screen-board");
  // worker-2 waits on a prompt (needs you), then its pane reads done: Trust all, no turn ran.
  await app.press("id:hook-done-w2");
  await app.wait(600);
  expect(app.shows("id:app-toast-worker-2")).toBe(false);
});

test("BB-29: the desktop view shown is kept for a reload (only view ids are read back)", async () => {
  expect(parseLastView("board")).toBe("board");
  expect(parseLastView("agent")).toBe(null);
  expect(parseLastView(null)).toBe(null);
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.keyboard.press("mod+shift+b");
  await app.waitFor("id:screen-board");
  await app.waitUntil(() => app.storage()[LAST_VIEW_KEY] === "board");
});

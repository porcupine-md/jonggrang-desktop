// The shell over the mock store: breakpoints and navigation.
import { expect, open, test } from "nsh/test";
import type { Agent, Pane, Store } from "../store";
import { boardAgentStatus } from "../screens/board/model";
import { agentStatusOf } from "../screens/machines/model";
import { paneStatus as paneHeaderStatus } from "../screens/panes/model";
import { agentAge, agentEntries } from "./status";
import { compactStatus, KNOWN_SPACES_KEY, SIDEBAR_WIDTH } from "./Sidebar";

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
  // One top bar: tab chips, no breadcrumb band.
  expect(app.texts("id:tabstrip").join(" ")).toContain("worker-1");
  expect(app.texts("id:toolbar").join(" ")).not.toContain("›");
  // Status bar: machine · project · branch, and counts.
  await app.waitUntil(() => app.texts("id:status-where").join(" ").includes("devbox · app · main"));
  // Views open as tabs (the Board row too).
  await app.press("id:side-board");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.texts("id:tabstrip").join(" ")).toContain("Board");
  // Back returns to the agent.
  await app.keyboard.press("alt+left");
  expect(app.shows("id:screen-panes")).toBe(true);
  // Inspector (docked at >= 1280).
  await app.keyboard.press("ctrl+alt+i");
  expect(app.texts("id:inspector").join(" ")).toContain("worker-1");
  // Sidebar toggle (Linux: Ctrl+Shift+B).
  await app.keyboard.press("ctrl+shift+b");
  expect(app.shows("id:sidebar")).toBe(false);
  // Palette.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
});

test("desktop: overlays palette lists tasks, menu commands and opens as split", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:toolbar-search");
  await app.waitFor("id:goto");
  const t = app.texts("id:goto").join(" ");
  for (const s of ["worker-1", "login-form", "app", "devbox"]) expect(t).toContain(s);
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

  // The split toggle opens the next choice beside the current one.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:goto");
  await app.press("id:goto-split");
  await app.press("id:goto >> text:worker-2");
  await app.waitFor("id:splits");

  // Go to Agent… (mod+p) pre-fills '@': agents only.
  await app.keyboard.press("mod+p");
  await app.waitFor("id:goto");
  const agents = app.texts("id:goto").join(" ");
  expect(agents).toContain("worker-1");
  expect(agents).not.toContain("login-form");
});

test("desktop: keyboard shortcuts sheet from the shortcut and the palette", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.keyboard.press("ctrl+shift+/");
  await app.waitFor("id:shortcuts-list");
  expect(app.texts("id:shortcut-hide-sidebar").join(" ")).toContain("Ctrl+Shift+B");
  expect(app.texts("id:shortcut-go-to-agent").join(" ")).toContain("Ctrl+P");
  expect(app.shows("id:shortcuts-group-help")).toBe(true);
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

test("desktop: needs-you and done toasts on any screen, inbox badges", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  // Away from the Inbox: the Board.
  await app.keyboard.press("mod+shift+3");
  expect(app.shows("id:screen-board")).toBe(true);
  expect(app.shows("id:screen-inbox")).toBe(false);

  await app.press("id:hook-block-w1");
  await app.waitFor("id:app-toast-worker-1");
  expect(app.texts("id:app-toast-worker-1").join(" ")).toContain("worker-1 needs you");
  expect(app.texts("id:side-inbox-needs").join("")).toContain("1");
  // Amber, not red: the toast is a v3 Banner with a "Needs you" pill (red is only for failures).
  expect(app.texts("id:app-toast-worker-1").join(" ")).toContain("Needs you");

  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  expect(app.texts("id:app-toast-worker-2").join(" ")).toContain("worker-2 finished");
  expect(app.texts("id:app-toast-worker-2").join(" ")).not.toContain("Needs you");
  // No "1 done" chip beside the count: done-unseen is the blue dot on Inbox rows.
  expect(app.shows("id:side-inbox-done")).toBe(false);
  await app.press("id:app-toast-worker-2-close");
  expect(app.shows("id:app-toast-worker-2")).toBe(false);

  // The status bar counts the agent that needs you (amber pill).
  await app.waitFor("id:status-needs");
  expect(app.texts("id:status-needs").join(" ")).toContain("1 needs you");
  // The Activity feed started with the shell: it has the event.
  await app.keyboard.press("mod+shift+2");
  await app.waitUntil(() => app.texts("id:activity-list").join("|").includes("worker-1 needs you"));
  await app.keyboard.press("mod+shift+3");

  // Clicking a toast opens that agent's pane view.
  await app.press("id:app-toast-worker-1-body");
  expect(app.shows("id:app-toast-worker-1")).toBe(false);
  expect(app.shows("id:screen-panes")).toBe(true);
  expect(app.texts("id:tabstrip").join(" ")).toContain("worker-1");
});

test("phone: toast over any tab, red count on the Inbox tab (no done chip)", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:hook-connect");
  await app.press("id:bottom-machines");
  await app.waitUntil(() => app.shows("id:screen-machines"));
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
  await app.keyboard.press("mod+shift+3");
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
  expect(app.shows("id:desktop")).toBe(true);
  expect(app.shows("id:bottombar")).toBe(false);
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

test("desktop: host tabs draw the host's split tree; resize, zoom, rename, reorder follow the host", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:htab-w1-t1");
  // The flat app tabs stay; the host's tabs follow them in the strip.
  expect(app.shows("id:tabstrip")).toBe(true);
  expect(app.texts("id:host-tabs").join(" ")).toContain("team");
  await app.press("id:htab-w1-t1");
  await app.waitFor("id:host-tab-view");
  // mock layout: lead on the left, worker-1 over worker-2 on the right.
  await app.waitFor("id:hpane-w1-p1");
  for (const p of ["w1-p1", "w1-p2", "w1-p3"]) expect(app.shows(`id:hpane-${p}`)).toBe(true);
  expect(app.shows("id:hsplit-w1-p1")).toBe(true);
  expect(app.shows("id:hsplit-w1-p2")).toBe(true);
  // The mirror tab's panes are named in their headers.
  expect(app.texts("id:host-tab-view").join(" ")).toContain("lead");
  // A host tab whose pane needs you gets the amber pill on its chip.
  await app.press("id:hook-block-w1");
  await app.waitUntil(() => app.texts("id:htab-status-w1-t1").join(" ").includes("Needs you"));

  // Dragging a divider: one debounced split_resize for the pane left of it.
  await app.drag("label:Resize host split >> nth=1", { x: 120 });
  for (let i = 0; i < 40 && !app.texts("id:hook-calls").join(" ").includes("splitResize"); i++) {
    await new Promise((r) => setTimeout(r, 50));
    await app.press("id:hook-dump");
  }
  const resize = app.texts("id:hook-calls").join(" ");
  expect(resize).toContain('splitResize(["w1:p1"');
  expect(resize.split("splitResize").length - 1).toBe(1);

  // candi zooms worker-1: only that pane shows, marked zoomed; unzoom restores the tree.
  await app.press("id:hook-zoom");
  await app.waitFor("id:hpane-zoomed-w1-p2");
  expect(app.shows("id:hpane-w1-p1")).toBe(false);
  await app.press("id:hook-zoom");
  await app.waitFor("id:hpane-w1-p1");
  expect(app.shows("id:hpane-zoomed-w1-p2")).toBe(false);

  // Rename on the host from the tab's right-click menu (no pencil on the active tab); tab.renamed brings the new label back.
  expect(app.shows("id:htab-rename-w1-t1")).toBe(false);
  await app.rightClick("id:htab-w1-t1");
  await app.waitFor("id:htab-rename-w1-t1");
  await app.press("id:htab-rename-w1-t1");
  await app.waitFor("id:htab-dialog");
  await app.type("id:htab-dialog-field-label", "-x");
  await app.press("id:htab-dialog-confirm");
  await app.waitUntil(() => app.texts("id:host-tabs").join(" ").includes("team-x"));

  // Drag-to-reorder: logs dropped on team moves it to place 1 (tab_move), live via tab.moved.
  await app.press("id:hook-add-tab");
  await app.waitFor("id:htab-w1-t2");
  await app.drag("id:htab-w1-t2", "id:htab-drop-w1-t1");
  await app.waitUntil(() => {
    const t = app.texts("id:host-tabs").join(" ");
    return t.indexOf("logs") >= 0 && t.indexOf("logs") < t.indexOf("team-x");
  });
  await app.press("id:hook-dump");
  expect(app.texts("id:hook-calls").join(" ")).toContain('tabMove(["w1:t2",1])');
});

test("desktop: read-only mode disables host layout edits", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:htab-w1-t1");
  await app.press("id:hook-readonly");
  await app.press("id:htab-w1-t1");
  await app.waitFor("id:hpane-w1-p1");
  let refused = "";
  await app.rightClick("id:htab-w1-t1");
  await app.waitFor("id:htab-rename-w1-t1");
  try {
    await app.press("id:htab-rename-w1-t1");
  } catch (e) {
    refused = String((e as { code?: string }).code ?? e);
  }
  expect(refused).toContain("ERR_NSH_TEST_DISABLED");
  expect(app.shows("id:htab-dialog")).toBe(false);
});

test("desktop: a 0.47 host keeps the flat tab list (no host tabs)", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-old-host");
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-agent-worker-1");
  expect(app.shows("id:screen-panes")).toBe(true);
  // The app's own tabs only: Machines and worker-1, no host section.
  expect(app.shows("id:tabstrip")).toBe(true);
  expect(app.shows("id:host-tabs")).toBe(false);
  expect(app.count("id:tabstrip >> text:worker-1")).toBe(1);
});

test("phone: one pane at a time; LivePane's pane grid lists its tab's panes in tree order", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:hook-connect");
  await app.press("id:bottom-inbox");
  await app.waitFor("text:worker-1: building the login form");
  await app.press("text:worker-1: building the login form");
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
  await app.waitFor("text:worker-1: building the login form");
  await app.press("text:worker-1: building the login form");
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

test("desktop sidebar: 288 wide, branch · count on every project, offline machines list their known projects", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  expect(app.layout("id:sidebar")!.width).toBe(SIDEBAR_WIDTH);
  expect(SIDEBAR_WIDTH).toBe(288);
  await app.press("id:hook-second-space");
  await app.press("id:hook-connect");
  await app.waitFor("id:side-machine-mac-mini");
  await app.waitFor("id:side-agent-worker-1");
  // Every project row has its right-aligned meta, not only the current one (api has one agent pane).
  await app.waitFor("id:side-project-api");
  await app.waitUntil(() => app.texts("id:side-project-api").join(" ").includes("1"));
  expect(app.texts("id:side-project-app").join(" ")).toMatch(/\d/);
  // mac-mini is not connected and has never been: nothing listed under it yet.
  expect(app.shows("id:side-known-mac-mini-app")).toBe(false);
  // Connect mac-mini: devbox is now offline and lists the projects seen on it, dimmed, "no agents".
  await app.press("id:side-machine-mac-mini");
  // Folded under "Seen before (2)" so a busy host does not flood the sidebar.
  await app.waitFor("id:side-more-devbox");
  expect(app.texts("id:side-more-devbox").join(" ")).toContain("Seen before (2)");
  await app.press("id:side-more-devbox");
  await app.waitFor("id:side-known-devbox-app");
  expect(app.texts("id:side-known-devbox-app").join(" ")).toContain("no agents");
  expect(app.texts("id:side-known-devbox-api").join(" ")).toContain("no agents");
  // Kept in Storage for the next run.
  await app.waitUntil(() => (app.storage()[KNOWN_SPACES_KEY] ?? "").includes("devbox"));
  expect(JSON.parse(app.storage()[KNOWN_SPACES_KEY]).devbox.map((p: { name: string }) => p.name)).toEqual(["app", "api"]);
});

test("desktop sidebar: idle agent rows stay readable (not faded with opacity)", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-lead");
  expect(app.viewStyle("id:side-agent-lead")!.effectiveOpacity).toBe(1);
});

test("desktop tabs: the active tab label is never italic", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-board");
  await app.press("id:side-board");
  await app.waitFor("id:tabstrip >> text:Board");
  expect(app.spanStyle("id:tabstrip >> text:Board").italic).toBe(false);
  await app.press("id:side-files");
  await app.waitFor("id:tabstrip >> text:Files");
  expect(app.spanStyle("id:tabstrip >> text:Files").italic).toBe(false);
});

test("sidebar agent rows: the status pill shrinks to a dot only when it would squeeze the task", () => {
  // At 288 a short name keeps the pill.
  expect(compactStatus(288, "worker-2", "Session store", "needs-you")).toBe(false);
  // Narrow, or a long name: the dot, so the task keeps its room.
  expect(compactStatus(220, "worker-2", "Session store", "needs-you")).toBe(true);
  expect(compactStatus(288, "integration-worker-12", "Indonesian copy", "failed")).toBe(true);
  // Working / done / idle draw no pill: never compact. No task: nothing to give room to.
  expect(compactStatus(200, "worker-2", "Session store", "working")).toBe(false);
  expect(compactStatus(200, "worker-2", undefined, "needs-you")).toBe(false);
});

test("desktop sidebar: agents keep a stable order (needs you first, then by name) as statuses change", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  const names = ["lead", "worker-1", "worker-2"];
  const order = () => [...names].sort((a, b) => app.layout(`id:side-agent-${a}`)!.y - app.layout(`id:side-agent-${b}`)!.y);
  const before = order();
  expect(before).toEqual([...before].sort((a, b) => a.localeCompare(b)));
  // worker-2 finishes: done does not move it.
  await app.press("id:hook-done-w2");
  await app.waitFor("id:app-toast-worker-2");
  expect(order()).toEqual(before);
  // worker-1 needs you: it goes first, the rest keep their order.
  await app.press("id:hook-block-w1");
  await app.waitUntil(() => order()[0] === "worker-1");
  expect(order().slice(1)).toEqual(before.filter((n) => n !== "worker-1"));
});

test("desktop sidebar: the current project shows branch · count on any screen", async () => {
  const app = await open(ENTRY, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-worker-1");
  await app.press("id:side-inbox");
  await app.waitUntil(() => /main · \d/.test(app.texts("id:side-project-app").join(" ")));
});

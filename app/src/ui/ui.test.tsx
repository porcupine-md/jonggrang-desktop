// UI kit: render + basic interactions, through the Gallery entry.
import { expect, open, test } from "nsh/test";
import { ERROR_LABEL, errorText, parseError } from "./errors";
import { STATUS_PRIORITY, contextTone, worstStatus, MODE_HINTS, harnessTone, paneStatus, paneUnseen, resolveAgentStatus } from "./tokens";

const desktop = { width: 1200, height: 2400, platform: "linux" as const };

test("pure helpers follow tokens.md §6", () => {
  expect(worstStatus(["idle", "working", "done"])).toBe("done");
  expect(worstStatus(["working", "blocked"])).toBe("blocked");
  expect(worstStatus([])).toBe("unknown");
  expect(STATUS_PRIORITY.working).toBeGreaterThan(STATUS_PRIORITY.idle);
  expect(contextTone(0.2)).toBe("ok");
  expect(contextTone(0.6)).toBe("warn");
  expect(contextTone(0.9)).toBe("error");
  expect(MODE_HINTS.NORMAL[0]).toEqual({ key: "ctrl+b", label: "prefix" });
  expect(MODE_HINTS.NAVIGATE[1]).toEqual({ key: "↑/↓", label: "workspace" });
  expect(harnessTone("claude")).toBe("info");
  expect(harnessTone("pi")).toBe("review");
});

test("resolveAgentStatus: needs-you/blocked > working > done > idle, pane wins ties", () => {
  // The real-host case: pane program says done, team_status says idle.
  expect(resolveAgentStatus("done", "idle")).toBe("done");
  expect(resolveAgentStatus("idle", "done")).toBe("done");
  expect(resolveAgentStatus("done", "working")).toBe("working");
  expect(resolveAgentStatus("working", "idle")).toBe("working");
  expect(resolveAgentStatus("permission", "working")).toBe("blocked");
  expect(resolveAgentStatus("done", "needs_you")).toBe("needs-you");
  expect(resolveAgentStatus("idle", "failed")).toBe("error");
  expect(resolveAgentStatus(undefined, "stopped")).toBe("idle");
  // A stopped agent is idle whatever its pane last showed.
  expect(resolveAgentStatus("working", "stopped")).toBe("idle");
  expect(resolveAgentStatus("running", null)).toBe("working");
  expect(resolveAgentStatus(null, undefined)).toBe("unknown");
  // Tie: the pane's word wins.
  expect(resolveAgentStatus("blocked", "error")).toBe("blocked");
});

test("paneStatus: the host's program_status and unseen flag beat the heuristics", () => {
  const ps = (state: string, source: string, seen = true) => ({ state, source, seen });
  // OSC 7501 / process: the program's own answer wins over the pane agent's status.
  expect(paneStatus({ agent: { status: "working" }, program_status: ps("blocked", "osc7501") })).toBe("blocked");
  expect(paneStatus({ agent: { status: "idle" }, program_status: ps("working", "process") })).toBe("working");
  // A shell pane with no agent: program_status is all there is.
  expect(paneStatus({ program_status: ps("error", "osc7501", false), unseen: true })).toBe("error");
  // Source agent: the pane agent status (kept fresh by agent_status events) wins.
  expect(paneStatus({ agent: { status: "blocked" }, program_status: ps("working", "agent") })).toBe("blocked");
  expect(paneStatus({ agent: {}, program_status: ps("working", "agent") })).toBe("working");
  // done (unseen) comes from the host flag: once seen it reads idle; error stays.
  expect(paneStatus({ agent: { status: "done" }, program_status: ps("done", "agent", false), unseen: true })).toBe("done");
  expect(paneStatus({ agent: { status: "done" }, program_status: ps("done", "agent", true), unseen: false })).toBe("idle");
  expect(paneStatus({ program_status: ps("error", "osc7501", true), unseen: false })).toBe("error");
  // Hosts before 0.48 say nothing about seen: done stays done.
  expect(paneStatus({ agent: { status: "done" } })).toBe("done");
  expect(paneUnseen({ agent: { status: "done" } })).toBe(null);
  expect(paneUnseen({ program_status: ps("done", "agent", false) })).toBe(true);
  expect(paneUnseen({ unseen: false, program_status: ps("done", "agent", false) })).toBe(false);
  expect(paneStatus(null)).toBe("unknown");
  // resolveAgentStatus takes the pane and keeps the documented precedence.
  const seenDone = { agent: { status: "done" }, program_status: ps("done", "agent"), unseen: false };
  expect(resolveAgentStatus(seenDone, "working")).toBe("working");
  expect(resolveAgentStatus(seenDone, "idle")).toBe("idle");
  expect(resolveAgentStatus({ program_status: ps("blocked", "osc7501") }, "working")).toBe("blocked");
  expect(resolveAgentStatus({ agent: { status: "working" } }, "stopped")).toBe("idle");
});

test("renders every component", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  for (const id of ["gallery", "sidebar-demo", "tabbar", "pane-1", "hintbar", "task-t2", "task-card", "palette", "keybar", "empty", "meter"]) {
    expect(app.shows(`id:${id}`)).toBe(true);
  }
  // Status: glyph plus label, candi chrome colours.
  expect(app.texts("id:dot-working").join(" ")).toContain("◐");
  expect(app.texts("id:dot-working").join(" ")).toContain("working");
  expect(app.texts("id:dot-blocked").join(" ")).toContain("●");
  expect(app.texts("id:dot-done").join(" ")).toContain("✔");
  expect(app.texts("id:dot-idle").join(" ")).toContain("○");
  expect(app.texts("id:dot-unknown").join(" ")).toContain("·");
  // Pane title, hint bar summary and mode badge.
  expect(app.texts("id:pane-1-title")[0]).toBe("worker-1 · claude · t1");
  const hint = app.texts("id:hintbar").join("");
  expect(hint).toContain("NORMAL");
  expect(hint).toContain("ctrl+b");
  expect(hint).toContain("3 agents");
  expect(hint).toContain("1 blocked");
  expect(hint).toContain("jonggrang 0.1.0");
  // Tab badges and zoom marker.
  const tabs = app.texts("id:tabbar").join(" ");
  expect(tabs).toContain("!");
  expect(tabs).toContain("done Z");
  expect(app.texts("id:meter").join("")).toContain("38%");
  expect(app.texts("id:task-t2").join(" ")).toContain("t1");
});

test("buttons, tabs, segments and rows report presses", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  await app.press("id:btn-primary");
  expect(app.texts("id:last-action")[0]).toBe("save");
  expect(app.enabled("id:btn-disabled")).toBe(false);
  await app.press("id:icon-more");
  expect(app.texts("id:last-action")[0]).toBe("more");
  await app.press("id:tabbar-review");
  expect(app.texts("id:last-action")[0]).toBe("tab:review");
  await app.press("id:tabbar-add");
  expect(app.texts("id:last-action")[0]).toBe("tab:add");
  await app.press("id:seg-memory");
  expect(app.texts("id:last-action")[0]).toBe("seg:memory");
  await app.press("id:space-scratch");
  expect(app.texts("id:last-action")[0]).toBe("space:scratch");
  await app.press("id:agents-section-action");
  expect(app.texts("id:last-action")[0]).toBe("sort:priority");
  expect(app.texts("id:agents-section").join(" ")).toContain("priority");
  await app.press("id:agent-w1");
  expect(app.texts("id:last-action")[0]).toBe("agent:worker-1");
  await app.press("id:task-t2");
  expect(app.texts("id:last-action")[0]).toBe("task:t2");
  await app.press("id:card-approve");
  expect(app.texts("id:last-action")[0]).toBe("approve");
  await app.press("id:empty-action");
  expect(app.texts("id:last-action")[0]).toBe("pair");
});

test("desktop toolbar, source list, inspector", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  expect(app.texts("id:toolbar").join(" ")).toContain("worker-1");
  expect(app.texts("id:inspector").join(" ")).toContain("needs you");
  await app.press("id:src-inbox");
  expect(app.texts("id:last-action")[0]).toBe("src:inbox");
  await app.press("id:src-w1");
  expect(app.texts("id:last-action")[0]).toBe("src:worker-1");
  await app.press("id:src-mbp-toggle");
  expect(app.texts("id:last-action")[0]).toBe("src:toggle");
  await app.press("id:toolbar-search");
  expect(app.texts("id:last-action")[0]).toBe("search");
});

test("key bar: plain keys, sticky ctrl, quick row", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  await app.press("id:keybar-esc");
  expect(app.texts("id:last-action")[0]).toBe("key:esc");
  await app.press("id:keybar-ctrl");
  await app.press("id:keybar-up");
  expect(app.texts("id:last-action")[0]).toBe("key:ctrl+up");
  await app.press("id:keybar-up");
  expect(app.texts("id:last-action")[0]).toBe("key:up");
  await app.longPress("id:keybar-ctrl");
  expect(app.shows("id:keybar-quick")).toBe(true);
  await app.press("id:keybar-ctrl-c");
  expect(app.texts("id:last-action")[0]).toBe("key:ctrl+c");
  expect(app.shows("id:keybar-quick")).toBe(false);
});

test("menu, sheet and palette", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  await app.press("id:menu-trigger");
  await app.waitFor("id:menu-keybinds");
  await app.press("id:menu-keybinds");
  expect(app.texts("id:last-action")[0]).toBe("menu:keybinds");

  await app.press("id:sheet-open");
  await app.waitFor("id:sheet-body");
  await app.press("id:sheet-close");
  await app.waitFor("id:sheet-body", { state: "gone" });

  expect(app.texts("id:palette").join(" ")).toContain("worker-2");
  await app.press("id:palette >> text:worker-2");
  expect(app.texts("id:last-action")[0]).toBe("palette:w2");
});

test("toast and dark scheme", async () => {
  const app = await open("./gallery.entry.tsx", { ...desktop, colorScheme: "dark" });
  expect(app.texts("id:toast").join(" ")).toContain("worker-3 needs you");
  const dark = app.viewStyle("id:gallery")?.backgroundColor;
  await app.press("id:scheme-toggle");
  const light = app.viewStyle("id:gallery")?.backgroundColor;
  expect(dark).toBe("#1e1e2eff");
  expect(light).toBe("#e6e9efff");
});

test("context menu: right-click on desktop draws the items", async () => {
  const app = await open("./gallery.entry.tsx", desktop);
  await app.rightClick("id:ctx-target");
  await app.waitFor("id:ctx-rename");
  const labels = app.texts().join(" ");
  for (const s of ["Rename pane", "Zoom", "Close pane"]) expect(labels).toContain(s);
  await app.press("id:ctx-zoom");
  expect(app.texts("id:last-action")[0]).toBe("ctx:zoom");
});

// Appearance setting (src/settings): dark by default, persisted, System follows the OS.
const DARK_BG = "#1e1e2eff";
const LIGHT_BG = "#e6e9efff";

test("theme: dark by default even when the system is light", async () => {
  const app = await open("../settings/settings.entry.tsx", { ...desktop, colorScheme: "light" });
  expect(app.viewStyle("id:settings")?.backgroundColor).toBe(DARK_BG);
  const gallery = await open("./gallery.entry.tsx", { ...desktop, colorScheme: "light" });
  expect(gallery.viewStyle("id:gallery")?.backgroundColor).toBe(DARK_BG);
});

test("theme: Light / System choices apply and persist", async () => {
  const app = await open("../settings/settings.entry.tsx", { ...desktop, colorScheme: "dark" });
  await app.press("id:theme-setting-choice-light");
  expect(app.viewStyle("id:settings")?.backgroundColor).toBe(LIGHT_BG);
  await app.waitUntil(() => app.storage()["jonggrang.theme"] === "light");

  await app.press("id:theme-setting-choice-system");
  expect(app.viewStyle("id:settings")?.backgroundColor).toBe(DARK_BG);
  await app.setColorScheme("light");
  expect(app.viewStyle("id:settings")?.backgroundColor).toBe(LIGHT_BG);
  await app.waitUntil(() => app.storage()["jonggrang.theme"] === "system");
});

test("theme: the stored choice is applied at start", async () => {
  const app = await open("../settings/settings.entry.tsx", { ...desktop, colorScheme: "dark", storage: { "jonggrang.theme": "light" } });
  await app.waitUntil(() => app.viewStyle("id:settings")?.backgroundColor === LIGHT_BG);
  expect(app.texts("id:theme-setting").join(" ")).toContain("Appearance");
  const bogus = await open("../settings/settings.entry.tsx", { ...desktop, colorScheme: "light", storage: { "jonggrang.theme": "purple" } });
  expect(bogus.viewStyle("id:settings")?.backgroundColor).toBe(DARK_BG);
});

test("errors: parseError splits [code] tool: message; errorText hides the prefix", () => {
  expect(parseError(new Error("[refused] git_commit: path outside the project"))).toEqual({
    code: "refused",
    message: "path outside the project",
    raw: "[refused] git_commit: path outside the project",
  });
  expect(parseError("confirm_timeout: git_commit: nobody answered").code).toBe("confirm_timeout");
  expect(parseError("unsupported: unknown tool: grep").code).toBe("unsupported");
  expect(parseError("[weird] something").code).toBe(null);
  expect(parseError("plain failure").message).toBe("plain failure");
  // The host's own copy of the label is not repeated.
  expect(errorText(new Error("[refused] pane_send: refused by the host: read-only pane"))).toBe("Refused by the host: read-only pane");
  expect(errorText("[confirm_denied] the user said no")).toBe(`${ERROR_LABEL.confirm_denied}: the user said no`);
  expect(errorText("[confirm_timeout] git_commit: confirm timed out")).toBe("No answer on the host (timed out): confirm timed out");
  expect(errorText("[mode] pane_send: read-only device")).toBe("Not allowed in this device's mode: read-only device");
  expect(errorText("unsupported: unknown tool: grep")).toBe("Not available on this host: grep");
  expect(errorText("[not_found] task t9")).toBe("Not found: task t9");
  expect(errorText("[failed] pane_keys: pane gone")).toBe("pane gone");
  expect(errorText("[refused]")).toBe("Refused by the host");
  expect(errorText("[failed]")).toBe("Failed");
  expect(errorText("no code here")).toBe("no code here");
  expect(errorText(null)).toBe("");
});

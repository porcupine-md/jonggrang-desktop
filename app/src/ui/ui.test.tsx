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
  expect(dark).toBe("#121316ff");
  expect(light).toBe("#f6f6f7ff");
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
const DARK_BG = "#121316ff";
const LIGHT_BG = "#f6f6f7ff";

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

// ---------------------------------------------------------------- v3 kit (kit.entry.tsx)

test("v3Status maps the one resolver onto the five v3 states", async () => {
  const { v3Status, v3Dimmed, projectColor } = await import("./tokens");
  expect(v3Status("working")).toBe("working");
  expect(v3Status("done")).toBe("done");
  expect(v3Status("blocked")).toBe("needs-you");
  expect(v3Status("needs-you")).toBe("needs-you");
  expect(v3Status("error")).toBe("failed");
  expect(v3Status("idle")).toBe("idle");
  expect(v3Status("unknown")).toBe("idle");
  expect(v3Status(resolveAgentStatus("permission", "working"))).toBe("needs-you");
  expect(v3Dimmed("idle")).toBe(true);
  expect(v3Dimmed("done")).toBe(false);
  expect(projectColor("jonggrang-desktop")).toBe(projectColor("jonggrang-desktop"));
});

test("v3 kit: status marks are shapes, pills say Needs you / Failed", async () => {
  const app = await open("./kit.entry.tsx", desktop);
  expect(app.shows("id:kit")).toBe(true);
  expect(app.shows("id:st-working-spinner")).toBe(true);
  expect(app.shows("id:st-done-dot")).toBe(true);
  expect(app.shows("id:st-idle-idle")).toBe(true);
  // No font glyphs: the spinner, dot and idle marks carry no text.
  expect(app.texts("id:st-working").join("")).toBe("");
  expect(app.texts("id:st-done").join("")).toBe("");
  expect(app.texts("id:st-idle").join("")).toBe("");
  expect(app.texts("id:st-needs-you").join(" ")).toBe("Needs you");
  expect(app.texts("id:st-failed").join(" ")).toBe("Failed");
  expect(app.texts("id:st-res").join(" ")).toBe("Needs you");
  // Rows: idle shows nothing; needs-you shows the pill; done the dot.
  expect(app.shows("id:row-lead-status-idle")).toBe(false);
  expect(app.texts("id:row-worker-2").join(" ")).toContain("Needs you");
  expect(app.shows("id:row-worker-3-status-dot")).toBe(true);
  expect(app.shows("id:row-worker-1-status-spinner")).toBe(true);
  expect(app.texts("id:avatar-j").join("")).toBe("J");
  expect(app.texts("id:harness-claude").join("")).toBe("C");
  expect(app.texts("id:nav-inbox-count").join("")).toBe("2");
  expect(app.texts("id:proj-jd").join(" ")).toContain("main · 3");
  // Pills use the amber / red tints.
  expect(app.viewStyle("id:pill-count")?.backgroundColor).toBe("#3a1f21ff");
});

test("v3 kit: buttons, tabs, rows and keys report presses", async () => {
  const app = await open("./kit.entry.tsx", desktop);
  const last = () => app.texts("id:kit-last")[0];
  await app.press("id:btn-approve");
  expect(last()).toBe("approve");
  await app.press("id:btn-yes");
  expect(last()).toBe("yes");
  await app.press("id:btn-stop");
  expect(last()).toBe("stop");
  expect(app.enabled("id:btn-off")).toBe(false);
  expect(app.viewStyle("id:btn-approve")?.backgroundColor).toBe("#80a5fcff");
  expect(app.viewStyle("id:btn-yes")?.backgroundColor).toBe("#e1a24fff");
  await app.press("id:tab-worker-2");
  expect(last()).toBe("tab:worker-2");
  expect(app.texts("id:tab-worker-2").join(" ")).toContain("Needs you");
  expect(app.texts("id:tab-lead").join(" ")).toContain("lead");
  expect(app.texts("id:tab-lead").join(" ")).not.toContain("Needs you");
  await app.press("id:row-worker-2");
  expect(last()).toBe("row:worker-2");
  await app.press("id:nav-board");
  expect(last()).toBe("nav:board");
  await app.press("id:banner-yes");
  expect(last()).toBe("banner:yes");
  await app.press("id:grow-w1");
  expect(last()).toBe("grow:worker-1");
  await app.press("id:keys-esc");
  expect(last()).toBe("key:esc");
  await app.press("id:keys-ctrl");
  expect(app.viewStyle("id:keys-ctrl")?.backgroundColor).toBe("#80a5fcff");
  await app.press("id:keys-compose");
  await app.waitFor("id:kit-sheet-body");
  await app.press("id:kit-sheet-send");
  await app.waitFor("id:kit-sheet-body", { state: "gone" });
  expect(last()).toBe("send");
});

test("v3 kit: neutral palette in dark and light", async () => {
  const app = await open("./kit.entry.tsx", { ...desktop, colorScheme: "dark" });
  expect(app.viewStyle("id:kit")?.backgroundColor).toBe("#121316ff");
  await app.press("id:kit-scheme");
  expect(app.viewStyle("id:kit")?.backgroundColor).toBe("#f6f6f7ff");
});

// ---------------------------------------------------------------- icons and avatars

const canvasOf = (nodes: { type: string; testID?: string | null; children: unknown[] }[], id: string): string | null => {
  for (const n of nodes) {
    if (n.testID === id) return n.type;
    const t = canvasOf(n.children as typeof nodes, id);
    if (t) return t;
  }
  return null;
};

test("icons: every name has path data; stand-in glyphs map to drawn icons", async () => {
  const { ICON_PATHS, ICON_NAMES, iconFor, GLYPH_ICONS } = await import("./Icons");
  for (const n of ["tray", "kanban", "file", "search", "sidebar", "split", "zoom", "more", "bell", "plus", "chevron", "keyboard", "pencil", "send", "gear", "grid", "back"]) {
    expect(ICON_NAMES).toContain(n);
  }
  for (const n of ICON_NAMES) {
    expect(ICON_PATHS[n].length).toBeGreaterThan(0);
    for (const d of ICON_PATHS[n]) expect(/^[Mm]/.test(d)).toBe(true);
  }
  expect(iconFor("▭")).toBe("tray");
  expect(iconFor("▦")).toBe("kanban");
  expect(iconFor("▤")).toBe("file");
  expect(iconFor("⌕")).toBe("search");
  expect(iconFor("◧")).toBe("sidebar");
  expect(iconFor("◫")).toBe("split");
  expect(iconFor("◨")).toBe("inspector");
  expect(iconFor("gear")).toBe("gear");
  expect(iconFor("Aa")).toBe(null);
  for (const v of Object.values(GLYPH_ICONS)) expect(ICON_NAMES).toContain(v);
});

test("icons: drawn on a canvas with no text; IconButton draws names and stand-ins", async () => {
  const app = await open("./kit.entry.tsx", desktop);
  const tree = app.layoutTree();
  expect(canvasOf(tree, "icon-tray")).toBe("canvas");
  expect(canvasOf(tree, "icon-gear")).toBe("canvas");
  expect(app.layout("id:icon-search")?.width).toBe(16);
  expect(app.texts("id:icons").join("")).toBe("");
  expect(canvasOf(tree, "ib-search-icon")).toBe("canvas");
  expect(canvasOf(tree, "ib-glyph-icon")).toBe("canvas");
  expect(app.texts("id:ib-glyph").join("")).toBe("");
  // A glyph with no icon stays text.
  expect(app.texts("id:ib-text").join("")).toBe("Aa");
});

test("harness avatars: tinted squares, letters, no · fallback", async () => {
  const { harnessLetter, harnessColors } = await import("./Kit");
  const { projectColor } = await import("./tokens");
  expect(harnessLetter("claude")).toBe("C");
  expect(harnessLetter("pi")).toBe("π");
  expect(harnessLetter("codex")).toBe("X");
  expect(harnessLetter("gemini")).toBe("G");
  expect(harnessLetter("", "api-worker")).toBe("A");
  expect(harnessLetter(null)).toBe("?");
  expect(harnessColors("claude").box).toBe("bg-harness-claude-bg");
  expect(harnessColors("pi").box).toBe("bg-harness-pi-bg");
  expect(harnessColors("Gemini")).toEqual(harnessColors("gemini"));
  for (const h of ["gemini", "aider", "opencode", "x"]) expect(harnessColors(h).box).not.toContain("red");
  expect(projectColor("app")).toBe("bg-tone-teal");

  const app = await open("./kit.entry.tsx", { ...desktop, colorScheme: "dark" });
  expect(app.viewStyle("id:harness-claude")?.backgroundColor).toBe("#4a2e24ff");
  expect(app.viewStyle("id:harness-pi-28")?.backgroundColor).toBe("#353c4bff");
  expect(app.texts("id:harness-pi-28").join("")).toBe("π");
  expect(app.layout("id:harness-pi-28")?.width).toBe(28);
  expect(app.texts("id:harness-gemini").join("")).toBe("G");
  expect(app.texts("id:harness-none").join("")).toBe("A");
  expect(app.viewStyle("id:avatar-app")?.backgroundColor).toBe("#6cc4c0ff");
  // Agent rows always carry the tinted avatar.
  expect(app.viewStyle("id:row-worker-1-avatar")?.backgroundColor).toBe("#4a2e24ff");
  await app.press("id:kit-scheme");
  expect(app.viewStyle("id:harness-claude")?.backgroundColor).toBe("#f3ded3ff");
});

test("v5 icons: every §13 name is drawn; retired glyphs map to icons", async () => {
  const { ICON_NAMES, iconFor } = await import("./Icons");
  const v5 = [
    "square-check", "message-square", "square-terminal", "file-text", "file-pen", "file-plus", "wrench", "mail",
    "shield-alert", "at-sign", "paperclip", "square", "arrow-up", "arrow-up-right", "external-link", "copy",
    "circle-check", "circle-x", "circle-alert", "circle-dashed", "loader", "check-check", "refresh", "laptop",
    "qr-code", "server", "chevrons-up-down", "scan", "flask", "eye", "info", "x",
  ];
  for (const n of v5) expect(ICON_NAMES).toContain(n);
  expect(iconFor("✖")).toBe("circle-x");
  expect(iconFor("◌")).toBe("circle-dashed");
  expect(iconFor("⚠")).toBe("circle-alert");
  expect(iconFor("▣")).toBe("square-terminal");
  expect(iconFor("✉")).toBe("mail");
  expect(iconFor("⌄")).toBe("chevron-down");
  const app = await open("./kit.entry.tsx", desktop);
  const tree = app.layoutTree();
  for (const n of v5) expect(canvasOf(tree, `icon-${n}`)).toBe("canvas");
});

test("v5 kit: StatePill has no glyph; spinner, check strip and key chips", async () => {
  const { checkSteps } = await import("./Kit");
  expect(checkSteps({ gate: "failed" }).map((s) => `${s.label}:${s.state}`)).toEqual([
    "Leases:pending", "Gate:failed", "Review:pending", "Commit:pending",
  ]);
  const app = await open("./kit.entry.tsx", { ...desktop, colorScheme: "dark" });
  const pill = (s: string) => app.texts(`id:sp-${s}`).join("");
  expect(pill("needs-you")).toBe("Needs you");
  expect(pill("failed")).toBe("Failed");
  expect(pill("blocked")).toBe("Blocked");
  expect(pill("working")).toBe("Working");
  expect(pill("idle")).toBe("Idle");
  expect(pill("done")).toBe("Done");
  expect(app.viewStyle("id:sp-needs-you")?.backgroundColor).toBe("#3b3124ff");
  expect(app.viewStyle("id:sp-blocked")?.backgroundColor).toBe("#2c2740ff");
  // Spinner: a drawn arc, no text.
  expect(app.shows("id:spinner")).toBe(true);
  expect(app.texts("id:spinner").join("")).toBe("");
  expect(app.layout("id:spinner-14")?.width).toBe(14);
  // Check strip: icons for done/failed/pending, the spinner for running, "last run" slot.
  const tree = app.layoutTree();
  expect(canvasOf(tree, "checks-leases-icon")).toBe("canvas");
  expect(canvasOf(tree, "checks-gate-icon")).toBe("canvas");
  expect(app.shows("id:checks-review-spinner")).toBe(true);
  expect(app.shows("id:checks-review-icon")).toBe(false);
  expect(canvasOf(tree, "checks-commit-icon")).toBe("canvas");
  expect(app.texts("id:checks").join("")).toBe("LeasesGateReviewCommitlast run 10:58");
  expect(app.texts("id:checks-last").join("")).toBe("last run 10:58");
  expect(app.shows("id:checks-failed-last")).toBe(false);
  expect(canvasOf(tree, "checks-failed-gate-icon")).toBe("canvas");
  // Key chips: the key stays text (glyphs allowed in chips), hint after it.
  expect(app.texts("id:kc-n").join("")).toBe("N");
  expect(app.texts("id:kc-split-key").join("")).toBe("⌘\\");
  expect(app.texts("id:kc-split").join("")).toBe("⌘\\split");
  expect(app.texts("id:kc-esc").join("")).toBe("escto stop");
});

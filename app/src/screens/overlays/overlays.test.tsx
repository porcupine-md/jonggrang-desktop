// Overlays over the v4 mock store: the ⌘K palette (§3.7), the ⌘/ shortcut sheet
// (§4), the sessions switcher and context menus.
import { expect, open, test } from "nsh/test";
import { splitRows } from "./GoToAnything";
import { withCardOptions } from "./keymap";
import { capRows, matchScore, MAX_ROWS, MORE_ID, sameRows, visibleEntries, type PaletteEntry } from "./entries";

const ENTRY = "./overlays.entry.tsx";
const desktop = { width: 1200, height: 900, platform: "linux" as const };

async function connected(opts: object = desktop) {
  const app = await open(ENTRY, opts);
  await app.waitUntil(() => app.texts("id:agents").join("").includes("worker-1"));
  return app;
}

const log = (app: { texts(s: string): string[] }) => app.texts("id:log").join("\n");
const paletteText = (app: { texts(s: string): string[] }) => app.texts("id:goto").join(" ");

async function palette(app: Awaited<ReturnType<typeof connected>>, button = "id:btn-palette") {
  await app.press(button);
  await app.waitFor("id:goto");
  // The review item needs the review queue: wait for the contextual command.
  await app.waitUntil(() => paletteText(app).includes("Approve api-auth") || button !== "id:btn-palette");
}

test("palette: groups Commands, Agents, Tasks, Files in order, uppercase, over a dark scrim, 640 wide", async () => {
  const app = await connected();
  await palette(app);
  const t = paletteText(app);
  for (const s of ["COMMANDS", "AGENTS", "TASKS"]) expect(t).toContain(s);
  const y = (s: string) => app.layout(`id:goto >> text:${s}`)!.y;
  expect(y("COMMANDS")).toBeLessThan(y("AGENTS"));
  expect(y("AGENTS")).toBeLessThan(y("TASKS"));
  expect(app.layout("id:palette-panel")!.width).toBe(640);
  expect(app.layout("id:palette-scrim")!.width).toBe(1200);
  const panel = app.layout("id:palette-panel")!;
  expect(panel.y).toBeGreaterThan(100);
  expect(panel.y).toBeLessThan(140);
  // Footer: keys, prefixes and the sheet's key from the keymap.
  // The footer fits the panel (Linux keys are wider than ⌘ glyphs).
  const end = app.layout("id:goto-shortcuts")!;
  expect(end.clipped).toBe(false);
  expect(end.x + end.width).toBeLessThanOrEqual(panel.x + panel.width);
  const footer = app.texts("id:goto-footer").join(" ");
  for (const s of ["move", "run", "open in split", "Ctrl+⏎", "commands", "agents", "tasks", "All shortcuts", "Ctrl+Shift+/"]) expect(footer).toContain(s);
  // Files sit below the fold of the list: a word brings them up, after the tasks.
  await app.type("id:goto", "login");
  await app.waitUntil(() => paletteText(app).includes("FILES"));
  expect(y("TASKS")).toBeLessThan(y("FILES"));
  expect(paletteText(app)).toContain("src/login/**");
  // No unicode status glyphs: marks are drawn.
  for (const g of ["●", "▸", "◐", "✔", "✖", "⊟"]) expect(t).not.toContain(g);
});

test("palette: contextual review commands first, with keymap shortcuts; the first result is selected", async () => {
  const app = await connected();
  await palette(app);
  const t = paletteText(app);
  expect(t).toContain("Review · product lane");
  expect(t).toContain("Reject api-auth with comments");
  expect(t).toContain("Open review queue");
  expect(t).toContain("1 waiting for you");
  // v5 §9: commands lead with drawn icons (approve, reject, review queue, views).
  for (const i of ["circle-check", "circle-x", "eye", "kanban", "tray"]) expect(app.shows(`id:mark-icon-${i}`)).toBe(true);
  const texts = app.texts();
  for (const k of ["Ctrl+⏎", "Ctrl+Shift+R", "Ctrl+Shift+I", "Ctrl+Shift+B"]) expect(texts).toContain(k);
  // Approve is the topmost row and is selected: Return approves.
  const y = (s: string) => app.layout(`id:goto >> text:${s}`)!.y;
  expect(y("Approve api-auth")).toBeLessThan(y("Reject api-auth with comments"));
  await new Promise((r) => setTimeout(r, 50));
  await app.keyboard.press("enter");
  await app.waitFor("id:goto", { state: "gone" });
  await app.waitUntil(() => app.texts("id:calls").join("").includes("reviewApprove"));
  expect(app.texts("id:calls").join("")).toContain('"api-auth"');
});

test("palette: reject opens the Board; review queue opens the Inbox", async () => {
  const app = await connected();
  await palette(app);
  await app.press("id:goto >> text:Reject api-auth with comments");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open view:board:app pin");
  await palette(app);
  await app.press("id:goto >> text:Open review queue");
  expect(log(app)).toContain("open view:inbox pin");
});

test("palette: prefixes > @ # scope the groups; words filter; agents show pills and ⌘n", async () => {
  const app = await connected();
  await palette(app, "id:btn-commands");
  let t = paletteText(app);
  for (const s of ["Toggle Inspector", "Toggle Sidebar", "Keyboard Shortcuts", "Switch Session or Project…", "Inbox"]) expect(t).toContain(s);
  expect(t).not.toContain("Signup flow");
  expect(t).not.toContain("AGENTS");
  // Menu commands carry their shortcut, formatted for Linux.
  expect(t).toContain("Ctrl+Shift+B");
  expect(t).toContain("Ctrl+Alt+I");
  await app.press("id:goto >> text:Toggle Inspector");
  expect(log(app)).toContain("cmd inspector");
  await palette(app, "id:btn-commands");
  // Below the fold of the commands (v6 F13 actions sit above the menu's): a word brings it up.
  await app.type("id:goto", "devbox");
  await app.waitUntil(() => !paletteText(app).includes("Toggle Inspector"));
  await app.press("id:goto >> text:Machines › devbox");
  expect(log(app)).toContain("menu machine devbox");

  await palette(app, "id:btn-agent");
  t = paletteText(app);
  expect(t).toContain("worker-3");
  expect(t).toContain("Working");
  expect(t).toContain("Needs you");
  expect(t).not.toContain("TASKS");
  expect(t).not.toContain("Toggle Inspector");
  // v6 F13: agents in sidebar order are numbered from 1 (Ctrl+1…Ctrl+9), the lead first.
  expect(app.texts()).toContain("Ctrl+1");
  expect(app.texts()).not.toContain("Ctrl+Shift+B");

  await app.type("id:goto", "worker-3");
  await app.waitUntil(() => !paletteText(app).includes("worker-1"));
  expect(paletteText(app)).toContain("worker-3");
  await app.press("id:goto >> text:worker-3");
  expect(log(app)).toContain("open agent:devbox:app:worker-3 pin");

  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  await app.type("id:goto", "#");
  await app.waitUntil(() => !paletteText(app).includes("COMMANDS"));
  t = paletteText(app);
  for (const s of ["billing", "Invoice totals", "Failed", "api-auth", "Review", "Blocked", "Done"]) expect(t).toContain(s);
  expect(t).not.toContain("worker-1 ");
  await app.press("id:goto >> text:Invoice totals");
  expect(log(app)).toContain("open view:board:app pin");
});

test("palette: v6 F13 actions: Message <agent>, New task, Stop <agent>, Open shell", async () => {
  const app = await connected();
  await palette(app, "id:btn-commands");
  await app.type("id:goto", "message worker-1");
  await app.waitUntil(() => paletteText(app).includes("Message worker-1"));
  await app.press("id:goto >> text:Message worker-1");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open agent:devbox:app:worker-1 pin");

  await palette(app, "id:btn-commands");
  await app.type("id:goto", "new task");
  await app.waitUntil(() => paletteText(app).includes("New task (to the lead)"));
  await app.press("id:goto >> text:New task (to the lead)");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open view:board:app pin");

  // Stop is offered for a working agent and interrupts its turn: the Composer's Stop (the store's
  // stopAgent: "Stopping…", then idle once the interrupt shows). A 0.49 host: esc into its pane.
  await palette(app, "id:btn-commands");
  await app.type("id:goto", "stop worker-3");
  await app.waitUntil(() => paletteText(app).includes("Stop worker-3"));
  await app.press("id:goto >> text:Stop worker-3");
  await app.waitUntil(() => app.texts("id:calls").join("").includes('paneKeys(["w1:p4",["Escape"]])'));

  await palette(app, "id:btn-commands");
  await app.type("id:goto", "open shell");
  await app.waitUntil(() => paletteText(app).includes("New shell on devbox"));
});

test("palette: mod+enter opens the selection in a split", async () => {
  const app = await connected();
  await palette(app, "id:btn-agent");
  await app.type("id:goto", "worker-3");
  await app.waitUntil(() => !paletteText(app).includes("worker-1"));
  await new Promise((r) => setTimeout(r, 50));
  await app.keyboard.press("mod+enter");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open agent:devbox:app:worker-3 split");
});

test("palette: recent first on an empty query; All shortcuts opens the sheet", async () => {
  const app = await connected();
  await palette(app, "id:btn-agent");
  await app.press("id:goto >> text:worker-2");
  await palette(app);
  expect(paletteText(app)).toContain("RECENT");
  await app.press("id:goto-shortcuts");
  await app.waitFor("id:shortcuts-list");
  expect(app.shows("id:goto")).toBe(false);
});

const SHEET: [string, string[]][] = [
  ["1", ["navigate", "board"]],
  ["2", ["agent", "split"]],
  ["3", ["approvals", "inbox", "review"]],
];
const ROWS = [
  "views", "agent", "cycle", "next-needs-you", "palette", "new-task", "filter", "close-drawer",
  "tabs", "composer", "send", "newline", "type-terminal", "stop", "split", "move-focus",
  "allow-once", "allow-other", "deny", "inbox-move", "mark-done", "retry",
  "approve", "reject", "comment",
];

test("shortcut sheet: three columns listing the §4 keymap; esc closes", async () => {
  const app = await connected();
  await app.press("id:btn-shortcuts");
  await app.waitFor("id:shortcuts-list");
  for (const [col, groups] of SHEET) {
    const c = app.layout(`id:shortcuts-col-${col}`)!;
    for (const g of groups) {
      const l = app.layout(`id:shortcuts-group-${g}`)!;
      expect(l.x).toBeGreaterThanOrEqual(c.x - 1);
      expect(l.x + l.width).toBeLessThanOrEqual(c.x + c.width + 1);
    }
  }
  expect(app.layout("id:shortcuts-col-1")!.x).toBeLessThan(app.layout("id:shortcuts-col-2")!.x);
  expect(app.layout("id:shortcuts-col-2")!.x).toBeLessThan(app.layout("id:shortcuts-col-3")!.x);
  for (const r of ROWS) expect(app.shows(`id:shortcut-${r}`)).toBe(true);
  expect(app.texts("id:shortcut-views").join(" ")).toContain("Ctrl+Shift+A");
  expect(app.texts("id:shortcut-agent").join(" ")).toContain("Ctrl+9");
  // v5 §10: the label wraps rather than truncating beside the wide Linux chips.
  expect(app.layout("id:shortcut-views-label")!.clipped).toBe(false);
  expect(app.texts("id:shortcut-agent").join(" ")).toContain("…");
  expect(app.texts("id:shortcut-reject").join(" ")).toContain("Ctrl+Shift+R");
  expect(app.texts("id:shortcut-move-focus").join(" ")).toContain("Ctrl+Alt+→");
  expect(app.texts("id:shortcuts-toggle").join(" ")).toContain("Ctrl+Shift+/ toggles this sheet");
  // Three columns, upper-case group labels.
  const t = app.texts("id:shortcuts-list").join(" ");
  for (const g of ["NAVIGATE", "BOARD", "AGENT", "SPLIT", "APPROVALS", "INBOX", "REVIEW"]) expect(t).toContain(g);
  await app.keyboard.press("escape");
  await app.waitFor("id:shortcuts-list", { state: "gone" });
});

test("palette: 'Switch to <project>' opens it fully (the store scopes to it by root, then its Board); the name outranks a path hint", async () => {
  const app = await connected();
  await app.press("id:btn-more-projects");
  await palette(app, "id:btn-commands");
  await app.type("id:goto", "koko");
  await app.waitUntil(() => paletteText(app).includes("Switch to KOKO") && paletteText(app).includes("Switch to notes"));
  // The first row (selected, Return runs it) is the project named KOKO, not notes under ~/KOKO.
  expect(paletteText(app).indexOf("Switch to KOKO")).toBeLessThan(paletteText(app).indexOf("Switch to notes"));
  await app.press("id:goto >> text:Switch to KOKO");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open view:board:KOKO pin");
  await app.waitUntil(() => app.texts("id:current-project").join("") !== "app");
  expect(app.texts("id:current-project").join("")).toMatch(/koko/i);
});

test("palette ranking: label words first, then label text, then hints and keywords (stable within a score)", () => {
  const row = (id: string, label: string, hint?: string, keywords?: string[]): PaletteEntry => ({ id, label, hint, keywords, section: "Commands", run: () => {} });
  const all = [
    row("a", "Switch to notes", "~/KOKO/notes", ["/home/me/KOKO/notes"]),
    row("b", "Switch to kokonut", "~/x"),
    row("c", "Switch to KOKO", "~/work/koko"),
    row("d", "Switch to other", "~/KOKO/other"),
  ];
  expect(visibleEntries(all, "koko", []).map((e) => e.id)).toEqual(["c", "b", "a", "d"]);
  expect(matchScore(all[2], "koko")).toBeGreaterThan(matchScore(all[1], "koko"));
  // No query: the given order.
  expect(visibleEntries(all, ">", []).map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
});

test("sessions switcher: projects by session, then machines", async () => {
  const app = await connected();
  await app.press("id:btn-sessions");
  await app.waitFor("id:sessions");
  await app.waitUntil(() => app.texts("id:sessions").join(" ").toUpperCase().includes("SESSION MAIN"));
  const t = app.texts("id:sessions").join(" ");
  expect(t).toContain("app");
  expect(t).toContain("devbox");
  await app.press("id:sessions >> text:app");
  expect(log(app)).toContain("open view:board:app pin");
});

test("agent context menu: open, split, inspect, actions", async () => {
  const app = await connected();
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Show in Inspector");
  await app.press("text:Show in Inspector");
  expect(log(app)).toContain("inspect agent:devbox:app:worker-1");
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Open as Split");
  await app.press("text:Open as Split");
  expect(log(app)).toContain("open agent:devbox:app:worker-1 split");
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Open in New Tab");
  const labels = app.texts().join(" ");
  for (const s of ["Open in New Tab", "Send Esc", "Restart", "Stop…", "Open Task login-form", "Copy Pane ID"]) expect(labels).toContain(s);
  await app.press("text:Open Task login-form");
  expect(log(app)).toContain("open view:board:app pin");
});

test("New shell on <machine>: palette opens a whole tab in the project's root and workspace and opens \"shell 1\"; Close Shell confirms, then pane_close", async () => {
  const app = await connected();
  await palette(app);
  await app.type("id:goto", "new shell");
  await app.waitFor("id:goto >> text:New shell on devbox");
  await app.press("id:goto >> text:New shell on devbox");
  await app.waitFor("id:goto", { state: "gone" });
  // The project runs in the own session: a new tab (full width), not a split of a split.
  await app.waitUntil(() => app.texts("id:calls").join("").includes("tabCreate"));
  const created = app.texts("id:calls").join("\n");
  expect(created).toMatch(/tabCreate\(\["shell","\/[^"]+","w1"/);
  expect(created).not.toContain("paneSplit");
  // Named "shell 1", not its terminal title.
  await app.waitUntil(() => /open agent:devbox:app:shell 1 pin/.test(log(app)));

  // The new shell's row: Close Shell… asks first; Cancel closes nothing.
  await app.waitFor("id:row-shell");
  await app.rightClick("id:row-shell");
  await app.waitFor("text:Close Shell…");
  await app.press("text:Close Shell…");
  await app.waitFor("id:shell-menu-confirm");
  expect(app.texts("id:shell-menu-confirm").join(" ")).toContain("Close shell 1?");
  await app.press("id:shell-menu-confirm-cancel");
  await app.waitFor("id:shell-menu-confirm", { state: "gone" });
  expect(app.texts("id:calls").join("")).not.toContain("paneClose");
  // Nobody on candi to confirm: the host refuses; the dialog says so in app wording, the row stays.
  await app.press("id:btn-refuse-close");
  await app.rightClick("id:row-shell");
  await app.waitFor("text:Close Shell…");
  await app.press("text:Close Shell…");
  await app.waitFor("id:shell-menu-confirm");
  await app.press("id:shell-menu-confirm-confirm");
  await app.waitFor("id:shell-menu-confirm-error");
  // In the app's words (as the terminal's banner): what to run on the host, never the host's text.
  const refusal = app.texts("id:shell-menu-confirm-error").join(" ");
  expect(refusal).toContain("Closing a shell needs your OK in candi on the host");
  expect(refusal).toContain("jonggrang attach");
  expect(refusal).not.toContain("confirm_nobody");
  expect(refusal).not.toContain("pane_close denied");
  expect(refusal).not.toContain("no candi client");
  expect(app.shows("id:row-shell")).toBe(true);
  await app.press("id:shell-menu-confirm-cancel");
  await app.waitFor("id:shell-menu-confirm", { state: "gone" });
  expect(app.shows("id:row-shell")).toBe(true);

  await app.press("id:btn-refuse-close");
  await app.rightClick("id:row-shell");
  await app.waitFor("text:Close Shell…");
  await app.press("text:Close Shell…");
  await app.waitFor("id:shell-menu-confirm");
  await app.press("id:shell-menu-confirm-confirm");
  await app.waitFor("id:row-shell", { state: "gone" });
  expect(app.texts("id:calls").join("").match(/paneClose/g)).toHaveLength(2);
});

test("palette: the Agents section lists the open project's shells as \"shell N\", never another project's panes", async () => {
  const app = await connected();
  await palette(app);
  await app.type("id:goto", "new shell");
  await app.waitFor("id:goto >> text:New shell on devbox");
  await app.press("id:goto >> text:New shell on devbox");
  await app.waitFor("id:goto", { state: "gone" });
  await app.waitUntil(() => /open agent:devbox:app:shell 1 pin/.test(log(app)));
  // Another project's panes (another session) come into the host's pane list.
  await app.press("id:btn-foreign-pane");
  await palette(app);
  await app.type("id:goto", "shell");
  await app.waitFor("id:goto >> text:shell 1");
  const t = paletteText(app);
  expect(t).not.toContain("new-test");
  expect(t).not.toContain("shell 2");
});

test("phone: palette is full screen and lists the same groups as on desktop", async () => {
  const app = await connected({ width: 390, height: 844 });
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  expect(app.shows("id:palette-scrim")).toBe(false);
  expect(app.layout("id:overlay-palette")?.width).toBe(390);
  await app.waitFor("id:goto >> text:worker-2");
  const t = paletteText(app);
  for (const s of ["Commands", "Agents", "Tasks", "login-form"]) expect(t).toContain(s);
  expect(app.layout("id:goto >> text:worker-2")!.height).toBeGreaterThan(0);
});

test("phone palette: a task's status pill sits at the right of its row", async () => {
  const app = await connected({ width: 390, height: 844 });
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  await app.type("id:goto", "#billing");
  await app.waitFor("id:goto >> text:Invoice totals");
  const label = app.layout("id:goto >> text:Invoice totals")!;
  const pill = app.layout("id:goto >> text:Failed")!;
  expect(Math.abs(pill.y + pill.height / 2 - (label.y + label.height / 2))).toBeLessThan(6);
  expect(pill.x).toBeGreaterThanOrEqual(label.x + label.width);
});

test("v3 sessions switcher: same panel, no glyphs", async () => {
  const app = await connected();
  await app.press("id:btn-sessions");
  await app.waitFor("id:sessions");
  expect(app.viewStyle("id:sessions")?.cornerRadii).toEqual([12, 12, 12, 12]);
  const t = app.texts("id:sessions").join(" ");
  for (const g of ["●", "▸", "▹", "⌂", "＋", "✎", "✖"]) expect(t).not.toContain(g);
});

test("palette closes when the window crosses the phone / desktop breakpoint", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  await app.setViewport(390, 844);
  await app.waitFor("id:goto", { state: "gone" });
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  expect(app.layout("id:overlay-palette")?.width).toBe(390);
});

// design/v6-PERF.md C1: a 90-task board must not render (or rebuild) every row.
const taskRows = (n: number, label = (i: number) => `task ${i}`): PaletteEntry[] =>
  Array.from({ length: n }, (_, i) => ({ id: `task:t${i}`, label: label(i), section: "Tasks", run: () => {} }));

test("palette perf: rows are capped at MAX_ROWS with a disabled 'N more' row", () => {
  const rows = capRows(visibleEntries(taskRows(90), "#", []));
  expect(rows.length).toBe(MAX_ROWS + 1);
  const more = rows[rows.length - 1];
  expect(more.id).toBe(MORE_ID);
  expect(more.label).toBe(`${90 - MAX_ROWS} more`);
  expect(more.disabled).toBe(true);
  expect(more.section).toBe("Tasks");
  const few = taskRows(10);
  expect(capRows(few)).toBe(few);
});

test("palette perf: a refresh that changes nothing shown keeps the same rows", () => {
  const a = taskRows(90);
  // New objects and new closures, same drawing: equal.
  expect(sameRows(a, taskRows(90))).toBe(true);
  expect(sameRows(a, taskRows(91))).toBe(false);
  expect(sameRows(a, taskRows(90, (i) => (i === 42 ? "renamed" : `task ${i}`)))).toBe(false);
  const b = taskRows(90);
  b[3] = { ...b[3], pill: { label: "Review", tone: "amber" } };
  expect(sameRows(a, b)).toBe(false);
});

test("BB-05: ⌘\\ opens an agents-only 'Split with…' picker; Enter splits with its first row, never runs a command", async () => {
  const app = await connected();
  await app.press("id:btn-split-picker");
  await app.waitFor("id:goto");
  const t = paletteText(app);
  expect(t).toContain("Split with…");
  expect(t).not.toContain("Approve");
  expect(t).not.toContain("Open Board");
  // worker-1 is the agent shown: left out.
  expect(t).not.toMatch(/\bworker-1\b/);
  await app.keyboard.press("enter");
  await app.waitUntil(() => / split$/m.test(log(app)));
  expect(log(app)).toMatch(/^open agent:.* split$/m);
});

test("BB-05 / BB-24 units: split rows keep agents only; the sheet reads the card's options", () => {
  const e = (id: string, label: string, section = "Agents", shortcut?: string) => ({ id, label, section, shortcut, run: () => {} });
  const rows = splitRows([e("cmd:approve:x", "Approve x", "Commands"), e("agent:lead", "lead", "Agents", "Ctrl+1"), e("agent:worker-1", "worker-1"), e("pane:%3", "shell 1"), e("task:t", "t", "Tasks")], "", "worker-1");
  expect(rows.map((r) => r.id)).toEqual(["agent:lead"]);
  expect(rows[0].shortcut).toBe(undefined);
  expect(splitRows([e("agent:lead", "lead"), e("agent:worker-2", "worker-2")], "@wor").map((r) => r.label)).toEqual(["worker-2"]);

  const km = [
    { id: "stop", group: "Agent", action: "Stop", keys: ["esc"] },
    { id: "allow-once", group: "Approvals", action: "Allow once", keys: ["1"] },
    { id: "allow-other", group: "Approvals", action: "The card's other options", keys: ["2…9"] },
    { id: "deny", group: "Approvals", action: "Deny", keys: ["Esc"] },
    { id: "inbox-move", group: "Inbox", action: "Move", keys: ["j"] },
  ];
  expect(withCardOptions(km, null)).toBe(km);
  const card = withCardOptions(km, [
    { key: "Escape", label: "Deny", hint: "esc", role: "deny" },
    { key: "2", label: "Auto mode", hint: "2", role: "other" },
    { key: "1", label: "Allow once", hint: "1", role: "once" },
  ]);
  expect(card.map((r) => `${r.id}:${r.action}:${r.keys.join()}`)).toEqual([
    "stop:Stop:esc",
    "allow-once:Allow once:1",
    "allow-other:Auto mode:2",
    "deny:Deny:Esc",
    "inbox-move:Move:j",
  ]);
});

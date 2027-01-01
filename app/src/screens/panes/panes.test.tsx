// Agent pane view over the mock store: desktop header/actions/terminal/composer,
// mobile live pane (key bar, compose sheet, swipe, pane map), terminal input parsing.
import { expect, open, test } from "nsh/test";
import { CLAUDE_COLS, CLAUDE_TEXT } from "./fixtures";
import { CLAUDE_MENU } from "./fixtures";
import { coalesce, paneConfirm, parseTerminalData, resolvePane, taskOf, tildePath, yesNoPrompt } from "./model";
import { contentCols, fitFontSize, lineCols } from "./PaneView";
import { softWrapText, TerminalRenderer, textCells, unwrappedCols, VtScreen, wrapSegments } from "./vt";
import { columnPanes, MIN_PANE_ROWS, openCount, PANE_HEADER_H } from "../../shell/HostLayout";

const ENTRY = "./panes.entry.tsx";
/** Opens the desktop pane's ⋯ menu and picks an entry. */
const desktopMenu = async (app: Awaited<ReturnType<typeof open>>, id: string) => {
  await app.press("id:action-more");
  await app.press(`id:agent-menu-${id}`);
};
const calls = async (app: Awaited<ReturnType<typeof open>>) => {
  await app.press("id:ctl-calls");
  const log = app.texts("id:shell-log").join("\n").split("\n");
  return log[log.length - 1] ?? "";
};

test("terminal input: keys immediately, text batched, pastes as text", () => {
  expect(parseTerminalData("ls\r")).toEqual([{ text: "ls" }, { key: "enter" }]);
  expect(parseTerminalData("\x1b[A\x1b")).toEqual([{ key: "up" }, { key: "esc" }]);
  expect(parseTerminalData("\x03\t\x7f")).toEqual([{ key: "ctrl+c" }, { key: "tab" }, { key: "backspace" }]);
  expect(parseTerminalData("\x1b[200~a\nb\x1b[201~")).toEqual([{ text: "a\nb" }]);
  expect(coalesce([{ text: "a" }, { text: "b" }, { key: "enter" }])).toEqual([{ text: "ab" }, { key: "enter" }]);
  expect(yesNoPrompt("x\n> Allow edit? (y/n)\n")).toBe("> Allow edit? (y/n)");
  expect(yesNoPrompt("done\n")).toBe(null);
});

test("confirms: a (y/n) line, or Claude Code's numbered menu with its keys", () => {
  expect(paneConfirm("x\n> Allow edit? (y/n)\n")).toEqual({ question: "> Allow edit? (y/n)", yes: "y", no: "n", noHint: "No sends n", command: "edit" });
  expect(paneConfirm("Allow Bash(npm test)? (y/n)")).toMatchObject({ heading: "Bash command", command: "npm test" });
  const menu = paneConfirm(CLAUDE_MENU)!;
  expect(menu.question).toBe("Do you want to proceed?");
  // The box above the question: heading, the command, its description (not the raw prompt).
  expect(menu.heading).toBe("Bash command");
  expect(menu.command).toBe("rm -rf target/ node_modules/.cache");
  expect(menu.detail).toBe("Clear the stale build cache before re-running");
  expect(menu.yes).toBe("1");
  expect(menu.no).toBe("esc");
  expect(menu.always).toEqual({ key: "2", label: "Always allow rm" });
  // A menu without a "don't ask again" choice offers no Always allow.
  const two = paneConfirm("Do you want to make this edit?\n❯ 1. Yes\n  2. No, tell Claude\n")!;
  expect(two.always).toBe(undefined);
  expect(two.yes).toBe("1");
  // A (y/n) line under the menu box (the demo host): the box's details and Always allow, the short question.
  const both = paneConfirm(`${CLAUDE_MENU.replace(/\s+$/, "")}\nAllow Bash(rm -rf target/)? (y/n)\n`)!;
  expect(both.question).toBe("Allow Bash(rm -rf target/)? (y/n)");
  expect(both.detail).toBe("Clear the stale build cache before re-running");
  expect(both.always?.label).toBe("Always allow rm");
  expect(both.noHint).toBe("No sends esc");
  expect(both.no).toBe("esc");
  // An older menu further up, with output since: only the (y/n) line counts.
  expect(paneConfirm(`${CLAUDE_MENU}  ⎿  done\nAllow edit? (y/n)\n`)!.noHint).toBe("No sends n");
  expect(paneConfirm("Do you want to proceed?\nmaybe later\n")).toBe(null);
  expect(paneConfirm("all done\n")).toBe(null);
});

test("model: pane and task resolution", () => {
  const panes = [
    { id: "p1", focused: true, tab: "t", agent: { name: "lead" } },
    { id: "p2", focused: false, tab: "t", title: "zsh" },
  ];
  expect(resolvePane(panes, { kind: "agent", name: "lead" })?.id).toBe("p1");
  expect(resolvePane(panes, { kind: "agent", name: "zsh" })?.id).toBe("p2");
  expect(resolvePane(panes, { kind: "agent", name: "x", pane: "p2" })?.id).toBe("p2");
  expect(resolvePane(panes, { kind: "agent", name: "x" })).toBe(null);
  const tasks = [
    { id: "a", title: "A", status: "running", assignee: "w" },
    { id: "b", title: "B", status: "approval", assignee: "w" },
    { id: "c", title: "C", status: "done", assignee: "w" },
  ];
  expect(taskOf(tasks, "w")?.id).toBe("b");
  expect(taskOf(tasks, "nobody")).toBe(null);
  // Pane headers show the home directory as ~.
  expect(tildePath("/home/me/code/app")).toBe("~/code/app");
  expect(tildePath("/Users/ann")).toBe("~");
  expect(tildePath("/homework/x")).toBe("/homework/x");
});

test("desktop: one-line header, inline confirm, ⋯ approve / esc, composer, split", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-tools");
  expect(app.shows("id:screen-panes")).toBe(true);
  expect(app.shows("id:live-pane")).toBe(false);
  expect(app.texts("id:agent-name")).toContain("worker-1");
  expect(app.shows("id:agent-harness")).toBe(true);
  // No floating display bar and no action row: split / zoom / ⋯ only.
  expect(app.shows("id:pane-tools")).toBe(false);
  expect(app.shows("id:action-zoom")).toBe(true);
  // The y/n confirm sits inline in the header (it replaces the task line meanwhile).
  await app.waitFor("id:callout");
  expect(app.texts("id:callout-text").join(" ")).toContain("(y/n)");
  expect(app.shows("id:agent-sub")).toBe(false);
  await app.press("id:callout-yes");
  await app.press("id:callout-no");
  await desktopMenu(app, "prompt-esc");
  await desktopMenu(app, "approve");
  let log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["y"]])');
  expect(log).toContain('paneKeys(["w1:p2",["n"]])');
  expect(log).toContain('paneKeys(["w1:p2",["esc"]])');
  expect(log).toContain('reviewApprove(["api-auth"');
  // Zoom → pane_zoom on the host.
  await app.press("id:action-zoom");
  expect(await calls(app)).toContain("paneZoom");
  // Composer → agent_prompt.
  await app.type("id:composer-input", "run the tests");
  await app.press("id:composer-send");
  log = await calls(app);
  expect(log).toContain('agentPrompt(["worker-1","run the tests"');
  // Split right with another pane → shell.open(..., "split").
  await app.press("id:action-split");
  await app.press("label:lead");
  expect(app.texts("id:shell-log").join("\n")).toContain("open:lead:split");
  // Without a confirm the header shows the muted task title · cwd; a click opens the inspector.
  await app.press("id:ctl-text");
  await app.waitFor("id:agent-sub");
  expect(app.shows("id:callout")).toBe(false);
  // (api-auth was approved above, so worker-1's task is now login-form.)
  expect(app.texts("id:agent-sub").join(" ")).toContain("Login form");
  await app.press("id:agent-task");
  expect(app.texts("id:shell-log").join("\n")).toContain("inspect:agent");
});

test("desktop: Claude Code's menu confirms inline; No sends esc", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-tools");
  await app.press("id:ctl-menu");
  await app.waitUntil(() => app.texts("id:callout-text").join("") === "Do you want to proceed?");
  await app.press("id:callout-yes");
  await app.press("id:callout-no");
  const log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["1"]])');
  expect(log).toContain('paneKeys(["w1:p2",["esc"]])');
});

test("desktop: read-only hides every action", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:action-zoom");
  await app.press("id:ctl-readonly");
  await app.waitUntil(() => !app.shows("id:action-zoom"));
  expect(app.shows("id:agent-header")).toBe(true);
  expect(app.shows("id:composer")).toBe(false);
  expect(app.shows("id:callout")).toBe(false);
});

/** The phone opens on a (y/n) confirm: answer it so its sheet closes. */
const answerSheet = async (app: Awaited<ReturnType<typeof open>>) => {
  await app.waitFor("id:needs-yes");
  await app.press("id:needs-yes");
  await app.waitUntil(() => !app.shows("id:needs-yes"));
};

test("phone: title, banner + needs-you sheet, key capsule, prompt line, compose, swipe, pane map", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:keys");
  expect(app.shows("id:live-pane")).toBe(true);
  expect(app.shows("id:agent-view")).toBe(false);
  // Centred title: the task, then agent · project · machine.
  expect(app.texts("id:live-title").join("")).toBe("Auth API");
  expect(app.texts("id:live-name").join("")).toBe("worker-1 · app · devbox");
  // Needs you: the amber capsule (name · task needs you, age) and the sheet; a y/n confirm offers no Always allow.
  expect(app.shows("id:live-banner")).toBe(true);
  expect(app.texts("id:live-banner").join(" ")).toContain("needs you");
  expect(app.texts("id:live-banner-task").join("")).toBe("· Auth API");
  expect(app.texts("id:live-banner-age").join("")).toBe("now");
  await app.waitFor("id:needs-yes");
  // The sheet shows what is asked about, not the raw (y/n) line.
  expect(app.texts("id:needs-command").join("")).toBe("edit to src/lib.rs");
  expect(app.texts("id:needs-title").join("")).toBe("worker-1 is asking");
  expect(app.texts("id:needs-yes").join("")).toBe("Yes");
  expect(app.shows("id:needs-handle")).toBe(true);
  expect(app.shows("id:needs-always")).toBe(false);
  // The backdrop leaves the header and the banner clear.
  const head = app.layout("id:live-header")!;
  const banner = app.layout("id:live-banner")!;
  expect(app.layout("id:needs-backdrop")!.y).toBeGreaterThanOrEqual(Math.max(head.y + head.height, banner.y + banner.height) - 1);
  await answerSheet(app);
  // The banner reopens it.
  await app.press("id:live-banner");
  await app.waitFor("id:needs-no");
  await app.press("id:needs-no");
  await app.waitUntil(() => !app.shows("id:needs-no"));
  let log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["y"]])');
  expect(log).toContain('paneKeys(["w1:p2",["n"]])');
  // Key capsule: esc, sticky ctrl + tab, ⇧tab, ^C.
  await app.press("id:keys-esc");
  await app.press("id:keys-ctrl");
  await app.press("id:keys-tab");
  await app.press("id:keys-shift+tab");
  await app.press("id:keys-ctrl+c");
  log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["esc"]])');
  expect(log).toContain('paneKeys(["w1:p2",["ctrl+tab"]])');
  expect(log).toContain('paneKeys(["w1:p2",["shift+tab"]])');
  expect(log).toContain('paneKeys(["w1:p2",["ctrl+c"]])');
  // Prompt line + round send → agent_prompt.
  await app.type("id:live-prompt-input", "next step");
  await app.press("id:live-send");
  log = await calls(app);
  expect(log).toContain('agentPrompt(["worker-1","next step"');
  // ‹ back asks the shell.
  await app.press("id:live-back");
  expect(app.texts("id:shell-log").join("\n")).toContain("back");
  // Compose sheet → agent_prompt.
  await app.press("id:keys-compose");
  await app.waitFor("id:compose-input");
  await app.type("id:compose-input", "hello");
  await app.press("id:compose-send");
  log = await calls(app);
  expect(log).toContain('agentPrompt(["worker-1","hello"');
  // Swipe the header left → next pane of the tab (worker-2).
  await app.drag("id:live-header", { x: -150, y: 0 });
  expect(app.texts("id:live-name").join("")).toContain("worker-2");
  // Pane map → lead.
  await app.press("id:live-map");
  await app.waitFor("id:map-w1-p1");
  await app.press("id:map-w1-p1");
  expect(app.texts("id:live-name").join("")).toContain("lead");
});

test("phone: Claude Code's menu offers Always allow in the sheet", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await answerSheet(app);
  await app.press("id:ctl-menu");
  await app.waitFor("id:needs-always");
  expect(app.texts("id:needs-title").join("")).toBe("worker-1 wants to run a command");
  expect(app.texts("id:needs-command").join("")).toBe("rm -rf target/ node_modules/.cache");
  expect(app.texts("id:needs-detail").join("")).toContain("Clear the stale build cache");
  expect(app.texts("id:needs-yes").join("")).toBe("Yes, run it");
  expect(app.texts("id:needs-always").join("")).toContain("Always allow rm");
  expect(app.texts("id:needs-tell").join("")).toContain("No sends esc");
  await app.press("id:needs-always");
  await app.waitUntil(() => !app.shows("id:needs-always"));
  expect(await calls(app)).toContain('paneKeys(["w1:p2",["2"]])');
});

test("desktop: Stop Agent… confirms first; cancel keeps the agent", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-tools");
  await app.press("id:action-more");
  await app.press("label:Stop Agent…");
  await app.waitFor("id:confirm-dialog");
  expect(app.texts("id:confirm-dialog-title").join("")).toBe("Stop worker-1?");
  expect(app.texts("id:confirm-dialog-message").join("")).toContain("api-auth");
  expect(app.texts("id:confirm-dialog-message").join("")).toContain("loses its context");
  await app.press("id:confirm-dialog-cancel");
  expect(app.shows("id:confirm-dialog")).toBe(false);
  expect(await calls(app)).not.toContain("agentStop");
  // Again, and confirm.
  await app.press("id:action-more");
  await app.press("label:Stop Agent…");
  await app.waitFor("id:confirm-dialog");
  await app.press("id:confirm-dialog-confirm");
  await app.waitUntil(() => !app.shows("id:confirm-dialog"));
  expect(await calls(app)).toContain('agentStop(["worker-1"');
});

test("desktop: a refused prompt shows the error and keeps the draft", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:composer-input");
  await app.press("id:ctl-fail-prompt");
  await app.type("id:composer-input", "run the tests");
  await app.press("id:composer-send");
  await app.waitFor("id:composer-error");
  expect(app.texts("id:composer-error").join("")).toContain("worker-1 is not running");
});

test("phone: Stop agent… confirms; a refused compose shows the error", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:keys");
  await answerSheet(app);
  await app.press("id:live-more");
  await app.press("label:Stop agent…");
  await app.waitFor("id:confirm-dialog");
  expect(app.texts("id:confirm-dialog-title").join("")).toBe("Stop worker-1?");
  await app.press("id:confirm-dialog-cancel");
  expect(await calls(app)).not.toContain("agentStop");
  await app.press("id:live-more");
  await app.press("label:Stop agent…");
  await app.waitFor("id:confirm-dialog");
  await app.press("id:confirm-dialog-confirm");
  await app.waitUntil(() => !app.shows("id:confirm-dialog"));
  expect(await calls(app)).toContain('agentStop(["worker-1"');
  // Compose sheet with a refused prompt: the sheet stays open with the error.
  await app.press("id:ctl-fail-prompt");
  await app.press("id:keys-compose");
  await app.waitFor("id:compose-input");
  await app.type("id:compose-input", "hello");
  await app.press("id:compose-send");
  await app.waitFor("id:compose-error");
  expect(app.texts("id:compose-error").join("")).toContain("worker-1 is not running");
  expect(app.shows("id:compose-input")).toBe(true);
});

/** The pane's grid as PaneView reports it: cols, rows, font size, mode, columns needed. */
const grid = (app: Awaited<ReturnType<typeof open>>) => {
  const m = /^(\d+)x(\d+) ([\d.]+)pt (\w+) need (\d+)$/.exec(app.texts("id:pane-grid").join(""));
  return m ? { cols: +m[1], rows: +m[2], font: +m[3], mode: m[4], need: +m[5] } : null;
};

test("no-wrap model: columns and the fit font size", () => {
  expect(lineCols("╭──╮  ")).toBe(4);
  expect(lineCols("⏵⏵ on")).toBe(5);
  expect(lineCols("日本")).toBe(4);
  expect(contentCols(CLAUDE_TEXT)).toBe(CLAUDE_COLS);
  // 120 columns on a 366 pt phone: 5 pt fits (≈ 7.5 pt would not).
  expect(fitFontSize(366, 120, 12)).toBe(5);
  expect(fitFontSize(2000, 120, 12)).toBe(12);
});

test("soft wrap model: plain lines break at the width, box rows stay whole, rules are cut", () => {
  const w = 20;
  const prose = "The vitest cache points at a module from before the rename.";
  const rows = softWrapText(prose, w).split("\n");
  expect(rows.every((r) => lineCols(r) <= w)).toBe(true);
  expect(rows.join(" ")).toBe(prose); // broke at spaces, dropped only them
  // A word longer than the width breaks mid-word.
  expect(softWrapText("x".repeat(45), w).split("\n").map((r) => r.length)).toEqual([20, 20, 5]);
  // Box rows are never broken; a bare rule is cut to the width.
  const boxRow = `│ ${"a".repeat(40)} │`;
  expect(softWrapText(boxRow, w)).toBe(boxRow);
  expect(softWrapText("─".repeat(60), w)).toBe("─".repeat(20));
  // A tree connector alone is not a box row.
  expect(softWrapText(`  └ ${"word ".repeat(10)}`, w).split("\n").length).toBeGreaterThan(1);
  // Wide characters are never split.
  const cjk = textCells("日本語日本語日本語日本語");
  for (const [, e] of wrapSegments(cjk, cjk.length, 5)) expect(cjk[e]?.ch ?? "end").not.toBe("");
  // The terminal must be as wide as the widest box row (the welcome box: 120).
  expect(unwrappedCols(CLAUDE_TEXT)).toBe(CLAUDE_COLS);
  expect(unwrappedCols(prose)).toBe(0);
});

test("soft wrap renderer: wrapped rows, cursor on its row, in-place patches", () => {
  const vt = new VtScreen(60, 4, 100);
  vt.write("aaaa bbbb cccc dddd eeee ffff gggg\r\n$ ");
  const out: string[] = [];
  const sink = { write: (d: string) => out.push(d), reset: () => out.push("<reset>") };
  const r = new TerminalRenderer();
  r.render(sink, vt, { cols: 20, rows: 10 }, false, 15);
  const first = out.join("");
  expect(first).toContain("aaaa bbbb cccc\r\ndddd eeee ffff\r\ngggg");
  expect(r.redraws).toBe(1);
  // Typing on the last row patches it: no second full redraw.
  out.length = 0;
  vt.write("ls");
  r.render(sink, vt, { cols: 20, rows: 10 }, false, 15);
  expect(r.redraws).toBe(1);
  expect(out.join("")).toContain("$ ls");
  // A new wrap width redraws.
  r.render(sink, vt, { cols: 20, rows: 10 }, false, 10);
  expect(r.redraws).toBe(2);
});

test("phone: wide Claude Code output soft-wraps; box rows scroll sideways; A−/A+ and Fit", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:keys");
  await answerSheet(app);
  await app.press("id:ctl-claude");
  await app.waitUntil(() => (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  let g = grid(app)!;
  expect(g.mode).toBe("soft");
  // Plain lines wrap at the phone's width (12 pt in ~366 pt: about 49 columns).
  const wrapCols = +app.texts("id:pane-softwrap").join("");
  expect(wrapCols).toBeGreaterThan(30);
  expect(wrapCols).toBeLessThan(60);
  expect(g.need).toBe(CLAUDE_COLS);
  expect(g.font).toBe(12);
  // The welcome box is wider than the phone: the terminal is in a horizontal scroll.
  expect(app.layout("id:pane-terminal")!.width).toBeGreaterThan(390);
  expect(app.shows("id:pane-wrap")).toBe(false); // wrap is desktop-only
  // The prompt line is the last one.
  expect(app.texts("id:pane-last").join("")).toContain("⏵⏵ bypass permissions");
  // Display controls live in the title's menu on a phone, never over the terminal.
  expect(app.shows("id:pane-tools")).toBe(false);
  const menu = async (id: string) => {
    await app.press("id:live-more");
    await app.press(`id:live-menu-${id}`);
  };
  await menu("larger");
  await app.waitUntil(() => grid(app)?.font === 13);
  await menu("smaller");
  await menu("smaller");
  await app.waitUntil(() => grid(app)?.font === 11);
  // Fit: smaller font, still every column, no wider than the pane.
  await menu("fit");
  await app.waitUntil(() => grid(app)?.mode === "fit");
  await app.waitUntil(() => (grid(app)?.font ?? 99) < 11 && (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  expect(app.layout("id:pane-terminal")!.width).toBeLessThan(391);
  await menu("fit");
  await app.waitUntil(() => grid(app)?.mode === "soft");
  await menu("larger"); // back to the default step for later tests
});

test("desktop: soft wrap by default; ⋯ Wrap off scrolls sideways", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-tools");
  await app.press("id:ctl-claude");
  await app.waitUntil(() => (grid(app)?.need ?? 0) >= CLAUDE_COLS);
  expect(grid(app)!.mode).toBe("soft");
  expect(grid(app)!.font).toBe(13);
  // Narrower: the 120-column welcome box is drawn smaller so it fits the pane.
  await app.setViewport(700, 800);
  await app.waitUntil(() => (grid(app)?.font ?? 13) < 13);
  expect(grid(app)!.font).toBeGreaterThanOrEqual(9);
  expect(app.layout("id:pane-terminal")!.width).toBeLessThanOrEqual(app.layout("id:pane-room")!.width + 0.5);
  // Much narrower: the box would need less than 70 %, so it keeps 13 pt and scrolls; plain lines wrap.
  await app.setViewport(660, 800);
  await app.waitUntil(() => grid(app)?.font === 13 && +app.texts("id:pane-softwrap").join("") < CLAUDE_COLS);
  // Wrap off (⋯): one long row per line, in a horizontal scroll.
  await desktopMenu(app, "wrap");
  await app.waitUntil(() => grid(app)?.mode === "scroll" && (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  await desktopMenu(app, "wrap");
  await app.waitUntil(() => grid(app)?.mode === "soft");
});

test("desktop: the header is one 28 pt line; the confirm is inside it, never over the terminal", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:callout");
  await app.waitUntil(() => (app.layout("id:pane-room")?.height ?? 0) > 0);
  const header = app.layout("id:agent-header")!;
  const room = app.layout("id:pane-room")!;
  const callout = app.layout("id:callout")!;
  expect(Math.round(header.height)).toBe(28);
  // The confirm is in the header line, above the terminal's box.
  expect(callout.y).toBeGreaterThanOrEqual(header.y);
  expect(callout.y + callout.height).toBeLessThanOrEqual(header.y + header.height + 0.5);
  expect(header.y + header.height).toBeLessThanOrEqual(room.y + 0.5);
  // The composer is a slim line under the terminal.
  const composer = app.layout("id:composer")!;
  expect(Math.round(composer.height)).toBeLessThanOrEqual(33);
  expect(composer.y).toBeGreaterThanOrEqual(room.y + room.height - 0.5);
  // The terminal is never taller than the box it is drawn in.
  await app.waitUntil(() => (app.layout("id:pane-terminal")?.height ?? 9999) <= (app.layout("id:pane-room")?.height ?? 0) + 0.5);
});

test("keymap from key_names: a key the host cannot name goes as its raw sequence", () => {
  const valid = (k: string) => !["home", "pageup"].includes(k);
  expect(parseTerminalData("\x1b[Hx\x1b[A", valid)).toEqual([{ text: "\x1b[Hx" }, { key: "up" }]);
  expect(parseTerminalData("\x1b[5~", valid)).toEqual([{ text: "\x1b[5~" }]);
  expect(parseTerminalData("\x1b[5~")).toEqual([{ key: "pageup" }]);
});

test("stream: live pane over the stream, marked seen, older output paged in", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitUntil(() => app.texts("id:pane-feed").join("") === "stream");
  let log = await calls(app);
  expect(log).toContain('paneStream(["w1:p2",1000])');
  expect(log).toContain('markSeen([{"pane":"w1:p2"}])');
  // Not polled: the store's needs-input check may read its screen once (`…,true]`), nothing else.
  expect(log.split("|").filter((c) => c.startsWith('paneRead(["w1:p2"') && !c.endsWith(",true])"))).toEqual([]);
  // Wrap off: the grid is the host's 120 columns.
  await desktopMenu(app, "wrap");
  await app.waitUntil(() => grid(app)?.need === 120);
  await desktopMenu(app, "wrap");
  // Live output reaches the view without polling.
  await app.press("id:ctl-text");
  await app.waitUntil(() => app.texts("id:pane-last").join("").includes("all tests pass"));
  // Older output: pane_read with an offset past what the stream gave; an empty page hides the button.
  await desktopMenu(app, "older");
  log = await calls(app);
  expect(log).toMatch(/paneReadAnsi\(\["w1:p2",\{"offset":\d+,"lines":200,"ansi":true\}\]\)/);
  // The empty page hides the entry.
  await app.press("id:action-more");
  await app.waitFor("id:agent-menu-wrap");
  expect(app.shows("id:agent-menu-older")).toBe(false);
});

test("0.47 host: the stream is refused, the view polls pane_read", async () => {
  const app = await open("./panes047.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitUntil(() => app.texts("id:pane-feed").join("") === "poll");
  await app.waitFor("id:callout");
  await app.press("id:ctl-text");
  await app.waitUntil(() => app.texts("id:pane-last").join("").includes("all tests pass"));
  expect(await calls(app)).toContain('paneRead(["w1:p2"');
  await app.press("id:action-more");
  await app.waitFor("id:agent-menu-wrap");
  expect(app.shows("id:agent-menu-older")).toBe(false);
});

// ---- host split (src/shell/HostLayout.tsx) around this view: one header per
// pane, one composer, collapsed stacked panes.
const SHELL = "../../shell/shell.entry.tsx";

test("host split: one v3 header per pane, composer only on the focused pane", async () => {
  const app = await open(SHELL, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:htab-w1-t1");
  await app.press("id:htab-w1-t1");
  await app.waitFor("id:hpane-w1-p3");
  expect(app.count("id:agent-header")).toBe(3);
  // No host title bar: the pane id is only in the header's tooltip.
  expect(app.texts("id:host-tab-view").join(" ")).not.toContain("w1:p1");
  expect(app.count("id:composer")).toBeLessThanOrEqual(1);
});

test("host split: stacked panes keep a readable height; extras collapse to their header", async () => {
  // openCount: as many panes as get MIN_PANE_ROWS rows; the rest are a header line each.
  const full = PANE_HEADER_H + MIN_PANE_ROWS * 18;
  expect(openCount(full * 3, 3)).toBe(3);
  expect(openCount(full * 2 + PANE_HEADER_H, 3)).toBe(2);
  expect(openCount(full, 3)).toBe(1);
  expect(openCount(100, 2)).toBe(1);
  // columnPanes: a chain of down splits of panes, else null.
  const leaf = (pane: string) => ({ type: "pane" as const, pane });
  expect(columnPanes({ type: "split", direction: "down", children: [leaf("a"), { type: "split", direction: "down", children: [leaf("b"), leaf("c")] }] })).toEqual(["a", "b", "c"]);
  expect(columnPanes({ type: "split", direction: "right", children: [leaf("a"), leaf("b")] })).toBe(null);

  // A short window: worker-1 over worker-2 cannot both get 12 rows; one keeps
  // only its header line, the other the terminal.
  const app = await open(SHELL, { width: 1400, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:htab-w1-t1");
  await app.press("id:htab-w1-t1");
  await app.waitFor("id:hpane-w1-p3");
  expect(app.count("id:pane")).toBe(3);
  await app.setViewport(1400, 420);
  await app.waitUntil(() => app.count("id:pane") === 2);
  expect(app.count("id:agent-header")).toBe(3);
  expect(Math.round(app.layout("id:hpane-w1-p3")!.height)).toBeLessThanOrEqual(PANE_HEADER_H + 1);
  await app.setViewport(1400, 900);
  await app.waitUntil(() => app.count("id:pane") === 3);
});

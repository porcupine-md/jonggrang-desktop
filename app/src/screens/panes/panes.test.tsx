// Agent pane view over the mock store: desktop header/actions/terminal/composer,
// mobile live pane (key bar, compose sheet, swipe, pane map), terminal input parsing.
import { expect, open, test } from "nsh/test";
import { CLAUDE_COLS, CLAUDE_TEXT } from "./fixtures";
import { coalesce, parseTerminalData, resolvePane, taskOf, yesNoPrompt } from "./model";
import { contentCols, fitFontSize, lineCols } from "./PaneView";

const ENTRY = "./panes.entry.tsx";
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
});

test("desktop: header, approve, callout, esc, composer, split", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-actions");
  expect(app.shows("id:screen-panes")).toBe(true);
  expect(app.shows("id:live-pane")).toBe(false);
  expect(app.texts("id:agent-name")).toContain("worker-1");
  expect(app.texts("id:agent-header").join(" ")).toContain("api-auth");
  expect(app.texts("id:agent-header").join(" ")).toContain("awaiting approval");
  expect(app.shows("id:agent-harness")).toBe(true);
  // Pane content (polled) and the y/n callout.
  await app.waitFor("id:callout");
  expect(app.texts("id:callout-text").join(" ")).toContain("(y/n)");
  await app.press("id:callout-yes");
  await app.press("id:action-esc");
  await app.press("id:action-approve");
  let log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["y"]])');
  expect(log).toContain('paneKeys(["w1:p2",["esc"]])');
  expect(log).toContain('reviewApprove(["api-auth"');
  // Composer → agent_prompt.
  await app.type("id:composer-input", "run the tests");
  await app.press("id:composer-send");
  log = await calls(app);
  expect(log).toContain('agentPrompt(["worker-1","run the tests"');
  // Split right with another pane → shell.open(..., "split").
  await app.press("id:action-split");
  await app.press("label:lead");
  expect(app.texts("id:shell-log").join("\n")).toContain("open:lead:split");
  // Task click → inspector.
  await app.press("id:agent-task");
  expect(app.texts("id:shell-log").join("\n")).toContain("inspect:agent");
});

test("desktop: read-only hides every action", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-actions");
  await app.press("id:ctl-readonly");
  await app.waitFor("id:agent-header");
  expect(app.shows("id:agent-actions")).toBe(false);
  expect(app.shows("id:composer")).toBe(false);
  expect(app.shows("id:callout")).toBe(false);
});

test("phone: live pane, key bar, compose sheet, swipe and pane map", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:keybar");
  expect(app.shows("id:live-pane")).toBe(true);
  expect(app.shows("id:agent-view")).toBe(false);
  expect(app.texts("id:live-name")).toContain("worker-1");
  // Key bar: Esc, sticky Ctrl + arrow.
  await app.press("id:keybar-esc");
  await app.press("id:keybar-ctrl");
  await app.press("id:keybar-up");
  let log = await calls(app);
  expect(log).toContain('paneKeys(["w1:p2",["esc"]])');
  expect(log).toContain('paneKeys(["w1:p2",["ctrl+up"]])');
  // Compose sheet → agent_prompt.
  await app.press("id:keybar-compose");
  await app.waitFor("id:compose-input");
  await app.type("id:compose-input", "hello");
  await app.press("id:compose-send");
  log = await calls(app);
  expect(log).toContain('agentPrompt(["worker-1","hello"');
  // Swipe the header left → next pane of the tab (worker-2).
  await app.drag("id:live-header", { x: -150, y: 0 });
  expect(app.texts("id:live-name")).toContain("worker-2");
  // Pane map → lead.
  await app.press("id:live-map");
  await app.waitFor("id:map-w1-p1");
  await app.press("id:map-w1-p1");
  expect(app.texts("id:live-name")).toContain("lead");
});

test("desktop: Stop Agent… confirms first; cancel keeps the agent", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-actions");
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
  await app.waitFor("id:keybar");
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
  await app.press("id:keybar-compose");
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

test("phone: wide Claude Code output scrolls sideways instead of wrapping; A−/A+ and Fit", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:keybar");
  await app.press("id:ctl-claude");
  await app.waitUntil(() => (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  let g = grid(app)!;
  expect(g.mode).toBe("scroll");
  expect(g.need).toBe(CLAUDE_COLS);
  expect(g.font).toBe(12);
  // Wider than the phone: the terminal is in a horizontal scroll.
  expect(app.layout("id:pane-terminal")!.width).toBeGreaterThan(390);
  expect(app.shows("id:pane-wrap")).toBe(false); // wrap is desktop-only
  // The prompt line is the last one.
  expect(app.texts("id:pane-last").join("")).toContain("⏵⏵ bypass permissions");
  await app.press("id:pane-larger");
  await app.waitUntil(() => grid(app)?.font === 13);
  await app.press("id:pane-smaller");
  await app.press("id:pane-smaller");
  await app.waitUntil(() => grid(app)?.font === 11);
  // Fit: smaller font, still every column, no wider than the pane.
  await app.press("id:pane-fit");
  await app.waitUntil(() => grid(app)?.mode === "fit");
  await app.waitUntil(() => (grid(app)?.font ?? 99) < 11 && (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  expect(app.layout("id:pane-terminal")!.width).toBeLessThan(391);
  await app.press("id:pane-fit");
  await app.waitUntil(() => grid(app)?.mode === "scroll");
  await app.press("id:pane-larger"); // back to the default step for later tests
});

test("desktop: no wrap by default; Wrap fits the grid to a narrower pane", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:agent-actions");
  await app.press("id:ctl-claude");
  await app.waitUntil(() => (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
  expect(grid(app)!.mode).toBe("scroll");
  // A pane narrower than the content: wrap on → the grid is the pane's width.
  await app.setViewport(700, 800);
  await app.waitFor("id:pane-wrap");
  await app.press("id:pane-wrap");
  await app.waitUntil(() => grid(app)?.mode === "wrap" && (grid(app)?.cols ?? 999) < CLAUDE_COLS);
  await app.press("id:pane-wrap");
  await app.waitUntil(() => grid(app)?.mode === "scroll" && (grid(app)?.cols ?? 0) >= CLAUDE_COLS);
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
  expect(log).not.toContain('paneRead(["w1:p2"');
  // Host width: the grid is the host's 120 columns.
  await app.waitUntil(() => grid(app)?.need === 120);
  // Live output reaches the view without polling.
  await app.press("id:ctl-text");
  await app.waitUntil(() => app.texts("id:pane-last").join("").includes("all tests pass"));
  // Older output: pane_read with an offset past what the stream gave; an empty page hides the button.
  await app.waitFor("id:pane-older");
  await app.press("id:pane-older");
  await app.waitUntil(() => !app.shows("id:pane-older"));
  log = await calls(app);
  expect(log).toMatch(/paneReadAnsi\(\["w1:p2",\{"offset":\d+,"lines":200,"ansi":true\}\]\)/);
});

test("0.47 host: the stream is refused, the view polls pane_read", async () => {
  const app = await open("./panes047.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitUntil(() => app.texts("id:pane-feed").join("") === "poll");
  await app.waitFor("id:callout");
  await app.press("id:ctl-text");
  await app.waitUntil(() => app.texts("id:pane-last").join("").includes("all tests pass"));
  expect(await calls(app)).toContain('paneRead(["w1:p2"');
  expect(app.shows("id:pane-older")).toBe(false);
});

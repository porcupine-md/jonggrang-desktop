// Agent pane view over the mock store: desktop header/actions/terminal/composer,
// mobile live pane (key bar, compose sheet, swipe, pane map), terminal input parsing.
import { expect, open, test } from "nsh/test";
import { coalesce, parseTerminalData, resolvePane, taskOf, yesNoPrompt } from "./model";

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

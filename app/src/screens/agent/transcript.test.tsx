// v5 agent workspace helpers (design/v5-GAPS.md §1.2-1.3): tool-card icons and
// verbs, coloured +/- meta, Claude Code's "Called …" rows as cards, diff blocks,
// per-item expansion, approval button looks and digit keys.
import { expect, test } from "nsh/test";
import type { NeedsInput } from "../../store";
import { answerButtons, answerKeyFor, answerStyle, commandLine, isMcpCommand } from "./ApprovalCard";
import { activityTool, friendlyModel, harnessXml, hasMarkdown, markdownBlocks, mdSpans, modelBudget, modelFromOutput, modelMatches, modelSwitchOf, systemPrompt, isDiffBlock, isExpanded, shownItems, toggleExpanded, toolIcon, toolMeta, toolMetaParts, toolVerb } from "./model";
import { transcriptItemsOf } from "../../store";

test("model v5: tool icons and verbs, coloured +/-, Called rows as cards, diff blocks, expansion", () => {
  const tool = (name: string) => ({ type: "tool" as const, name, output: [] });
  expect(toolIcon(tool("Read"))).toBe("file-text");
  expect(toolIcon(tool("Edit"))).toBe("file-pen");
  expect(toolIcon(tool("Write"))).toBe("file-plus");
  expect(toolIcon(tool("Bash"))).toBe("square-terminal");
  expect(toolIcon(tool("Grep"))).toBe("search");
  expect(toolIcon(tool("mcp__jonggrang__mem_search"))).toBe("search");
  expect(toolIcon(tool("WebFetch"))).toBe("wrench");
  expect(toolVerb(tool("mcp__jonggrang__task_next"))).toBe("task_next");
  expect(toolVerb(tool("jonggrang - link_send (MCP)"))).toBe("link_send");
  // A 0.50 host's MCP names keep their card kinds.
  expect(shownItems([tool("mcp__jonggrang__task_next")], "normal")[0].kind).toBe("divider");
  expect(toolMetaParts({ ...tool("Edit"), added: 24, removed: 6 })).toEqual([
    { text: "+24", tone: "green" },
    { text: " ", tone: "muted" },
    { text: "−6", tone: "red" },
  ]);
  expect(toolMeta({ ...tool("Edit"), lines: 3, elapsed: "1s" })).toBe("3 lines · 1s");
  // Claude Code's collapsed rows become one compact card, not a divider line.
  const called = activityTool("Called jonggrang 3 times, ran 1 shell command");
  expect(called?.name).toBe("jonggrang");
  expect(called?.target).toBe("ran 1 shell command");
  expect(toolMeta(called!)).toBe("3 calls");
  expect(activityTool("Ran 2 shell commands")?.target).toBe("2 shell commands");
  expect(activityTool("Claimed task login-form")).toBe(null);
  const act = { type: "activity" as const, text: "Called jonggrang" };
  const shown = shownItems([act, { type: "activity", text: "Claimed task x" }], "normal");
  expect(shown.map((x) => x.kind)).toEqual(["tool", "divider"]);
  // The derived card keeps its identity, so a click's expansion sticks across renders.
  expect(shownItems([act], "normal")[0].item).toBe(shown[0].item);
  expect(shownItems([act], "summary")).toEqual([]);
  // Diff output is a collapsed Edit card with its counts.
  const diff = { type: "raw" as const, text: "12 + a\n13 + b\n14 - c\n" };
  expect(isDiffBlock(diff.text)).toBe(true);
  expect(isDiffBlock("plain output\nmore")).toBe(false);
  const d = shownItems([diff], "normal")[0];
  expect(d.kind === "tool" && d.tool === "edit" && !d.expanded && toolMeta(d.item)).toBe("+2 −1");
  const key = {};
  expect(isExpanded(key, true)).toBe(true);
  toggleExpanded(key, true);
  expect(isExpanded(key, true)).toBe(false);
});

test("approval v5: button looks, digit keys, esc", () => {
  const n: NeedsInput = {
    kind: "permission",
    title: "Bash command",
    question: "Do you want to proceed?",
    command: "rm -rf target/",
    options: [
      { key: "1", label: "Yes" },
      { key: "2", label: "Yes, allow all edits during this session" },
      { key: "3", label: "Yes, and don't ask again for rm commands in /x" },
      { key: "4", label: "No, and tell Claude what to do differently (esc)" },
    ],
    raw_box: "",
  };
  const b = answerButtons(n);
  expect(b.map((x) => [x.label, answerStyle(x)])).toEqual([
    ["Deny", "deny"],
    ["Always allow rm", "ghost"],
    ["Allow for session", "outline"],
    ["Allow once", "primary"],
  ]);
  expect(answerKeyFor(b, "2")).toBe("2");
  expect(answerKeyFor(b, "Escape")).toBe("Escape");
  expect(answerKeyFor(b, "9")).toBe(null);
  expect(answerKeyFor(b, "a")).toBe(null);
});

test("approval: MCP tools show without `$`; the trust dialog's cursor keys get row-number caps", () => {
  const mcp: NeedsInput = { kind: "permission", title: "Tool use", question: "Do you want to proceed?", command: "jonggrang · task_done", options: [{ key: "1", label: "Yes" }], raw_box: "" };
  expect(isMcpCommand(mcp.command)).toBe(true);
  expect(commandLine(mcp)).toBe("jonggrang · task_done");
  expect(commandLine({ ...mcp, command: "npm test" })).toBe("$ npm test");
  expect(isMcpCommand("rm -rf a · b")).toBe(false);

  const trust: NeedsInput = {
    kind: "question",
    title: "Trust this folder?",
    question: "Trust this folder?",
    command: "/tmp/app",
    options: [
      { key: "enter", label: "No, exit", selected: true },
      { key: "down enter", label: "Yes, I trust this folder" },
    ],
    raw_box: "",
  };
  const b = answerButtons(trust);
  expect(b.map((x) => [x.label, x.hint, x.key, x.role])).toEqual([
    ["Exit", "1", "enter", "deny"],
    ["Trust this folder", "2", "down enter", "once"],
  ]);
  expect(answerKeyFor(b, "2")).toBe("down enter");
  expect(commandLine(trust)).toBe("/tmp/app");
});

test("transcript: harness XML is a system card; markdown blocks and spans", () => {
  const note = "<task-notification>\n<task-id>bgaow1gci</task-id>\n<status>completed</status>\n<summary>Background command \"Wait 90 seconds\" completed (exit code 0)</summary>\n</task-notification>";
  expect(harnessXml(note)).toEqual({ title: "Task notification", text: 'Background command "Wait 90 seconds" completed (exit code 0)', from: "system" });
  expect(systemPrompt(note)?.title).toBe("Task notification");
  const cmd = harnessXml("<command-name>/model</command-name>\n<command-args>haiku</command-args>");
  expect(cmd?.title).toBe("Command name");
  expect(cmd?.text).toBe("/model\nhaiku");
  expect(harnessXml("Please fix <b>this</b>")).toBe(null);
  expect(harnessXml("a < b and c > d")).toBe(null);
  const shown = shownItems([{ type: "user", text: note }], "normal")[0];
  expect(shown.kind).toBe("system");

  expect(mdSpans("run `npm test` **now** please")).toEqual([
    { text: "run " },
    { text: "npm test", code: true },
    { text: " " },
    { text: "now", bold: true },
    { text: " please" },
  ]);
  expect(mdSpans("a `**x**` b")).toEqual([{ text: "a " }, { text: "**x**", code: true }, { text: " b" }]);
  const md = "## Plan\n\nI'll do **two** things:\n\n1. Fix `login.ts`\n2. Run the tests\n   and report\n\n- one\n- two\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\nDone.";
  const blocks = markdownBlocks(md);
  expect(blocks.map((b) => b.type)).toEqual(["heading", "para", "list", "list", "code", "para"]);
  expect(blocks[0]).toEqual({ type: "heading", level: 2, spans: [{ text: "Plan" }] });
  const ol = blocks[2];
  expect(ol.type === "list" && ol.ordered && ol.items.map((i) => [i.marker, i.spans.map((x) => x.text).join("")])).toEqual([
    ["1.", "Fix login.ts"],
    ["2.", "Run the tests and report"],
  ]);
  const ul = blocks[3];
  expect(ul.type === "list" && !ul.ordered && ul.items.map((i) => i.marker)).toEqual(["•", "•"]);
  expect(blocks[4]).toEqual({ type: "code", lang: "ts", text: "const a = 1;\n\nconst b = 2;" });
  expect(hasMarkdown(md)).toBe(true);
  expect(hasMarkdown("Just a sentence. With 2 parts.")).toBe(false);
  // An unclosed fence runs to the end (a streaming reply).
  expect(markdownBlocks("```\nnpm test")).toEqual([{ type: "code", lang: null, text: "npm test" }]);
});

test("transcript v6 F10: kickoff and board nudges are one compact jonggrang line, pasted tags stripped", () => {
  const kick = '<pasted_content id="ff5e">\nYou are worker-1, a claude worker in a jonggrang team. Loop: call task_next.\n</pasted_content id="ff5e">';
  expect(systemPrompt(kick)).toEqual({ title: "kickoff", text: "You are worker-1, a claude worker in a jonggrang team. Loop: call task_next.", from: "jonggrang", compact: true });
  expect(systemPrompt("You are the lead. You start alone. Wait for the user's goal")?.title).toBe("kickoff");
  expect(systemPrompt("There is a ready task for you: call task_next.")).toEqual({ title: "board", text: "There is a ready task for you: call task_next.", from: "jonggrang", compact: true });
  expect(systemPrompt("Your task t3 was blocked from the board: stop working on it and call task_next.")?.compact).toBe(true);
  const shown = shownItems([{ type: "user", text: kick }, { type: "user", text: "There is a ready task for you: call task_next." }], "summary");
  expect(shown.map((x) => x.kind === "system" && [x.from, x.title, x.compact])).toEqual([
    ["jonggrang", "kickoff", true],
    ["jonggrang", "board", true],
  ]);
  // The user's own paste stays a You bubble, without the tags.
  const mine = shownItems([{ type: "user", text: '<pasted_content id="a1">\nfix the login form\n</pasted_content id="a1">' }], "normal")[0];
  expect(mine.kind === "user" && mine.text).toBe("fix the login form");
  expect(systemPrompt("is there a ready task for you?")).toBe(null);
});

test("transcript v6 F14: bold around code renders as bold spans, never literal asterisks", () => {
  expect(mdSpans("**`--json`:** prints JSON")).toEqual([
    { text: "--json", code: true, bold: true },
    { text: ":", bold: true },
    { text: " prints JSON" },
  ]);
  expect(mdSpans("use **the `x` flag** now")).toEqual([
    { text: "use " },
    { text: "the ", bold: true },
    { text: "x", code: true, bold: true },
    { text: " flag", bold: true },
    { text: " now" },
  ]);
  expect(mdSpans("`a` `b`")).toEqual([{ text: "a", code: true }, { text: " " }, { text: "b", code: true }]);
  expect(mdSpans("2 ** 3 is not bold")).toEqual([{ text: "2 ** 3 is not bold" }]);
  // A wrapped list item keeps bold code from its first line.
  const l = markdownBlocks("- **`x`** first\n  second")[0];
  expect(l.type === "list" && l.items[0].spans).toEqual([{ text: "x", code: true, bold: true }, { text: " first second" }]);
});

// The jg-uji screenshot: the composer's model menu typed `/model opus` into a Claude Code pane.
const SHOT = [
  { id: "1", kind: "system", text: "<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args>opus</command-args>" },
  { id: "2", kind: "system", text: "<local-command-stdout>Set model to Opus 5.5 and saved as your default for new sessions</local-command-stdout>" },
];

test("transcript: a slash command is one compact row, never raw tags (host and screen paths)", () => {
  const shown = shownItems(transcriptItemsOf(SHOT), "normal");
  expect(shown.length).toBe(1);
  expect(shown[0]).toMatchObject({ kind: "command", command: "/model opus", output: "Set model to Opus 5.5 and saved as your default for new sessions", failed: false });
  // Summary density keeps it too.
  expect(shownItems(transcriptItemsOf(SHOT), "summary")[0].kind).toBe("command");
  // The screen parser's item (❯ /model opus + ⎿ …) and a bare `/clear` prompt.
  const screen = shownItems(
    [
      { type: "tool", name: "/model", target: "opus", output: ["Set model to Opus 5.5"], ok: true },
      { type: "user", text: "/clear" },
      { type: "user", text: "/tmp/x is gone, fix it" },
    ],
    "normal",
  );
  expect(screen.map((s) => s.kind)).toEqual(["command", "command", "user"]);
  // Unknown harness XML in a system event: a system card, tags stripped.
  const other = shownItems([{ type: "activity", text: "<bash-notification><summary>Shell 2 exited</summary></bash-notification>" }], "normal")[0];
  expect(other).toMatchObject({ kind: "system", title: "Bash notification", text: "Shell 2 exited" });
  for (const s of [...shown, ...screen, other]) expect(JSON.stringify("text" in s ? s.text : "command" in s ? s.command + s.output : "")).not.toContain("<command");
});

test("model: the transcript's /model result, friendly names, the menu tick and the budget", () => {
  expect(modelFromOutput("Set model to Opus 5.5 and saved as your default for new sessions")).toBe("Opus 5.5");
  expect(modelFromOutput("Set model to sonnet (claude-sonnet-5-5)")).toBe("sonnet");
  expect(modelFromOutput("Kept model as Haiku 5.5")).toBe("Haiku 5.5");
  expect(modelFromOutput("Set model to **Opus 5.5**")).toBe("Opus 5.5");
  expect(modelFromOutput("the tests passed")).toBe(null);
  expect(modelSwitchOf(transcriptItemsOf(SHOT))).toEqual({ model: "Opus 5.5", count: 1 });
  expect(modelSwitchOf([])).toEqual({ model: null, count: 0 });
  expect(friendlyModel("haiku")).toBe("Haiku");
  expect(friendlyModel("claude-opus-5-5")).toBe("Opus 5.5");
  expect(friendlyModel("claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
  expect(friendlyModel("claude-opus-5-5[1m]")).toBe("Opus 5.5 (1M)");
  expect(friendlyModel("Opus 5.5")).toBe("Opus 5.5");
  expect(friendlyModel("gpt-5")).toBe("gpt-5");
  expect(modelMatches("Opus 5.5", "opus")).toBe(true);
  expect(modelMatches("Opus 5.5", "haiku")).toBe(false);
  expect(modelBudget("Opus 5.5")).toBe(200000);
  expect(modelBudget("Opus 5.5 (1M)")).toBe(1000000);
  expect(modelBudget("gpt-5")).toBe(null);
  expect(modelBudget(null)).toBe(null);
});

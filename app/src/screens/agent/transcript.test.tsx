// v5 agent workspace helpers (design/v5-GAPS.md §1.2-1.3): tool-card icons and
// verbs, coloured +/- meta, Claude Code's "Called …" rows as cards, diff blocks,
// per-item expansion, approval button looks and digit keys.
import { expect, test } from "nsh/test";
import type { NeedsInput } from "../../store";
import { answerButtons, answerKeyFor, answerStyle } from "./ApprovalCard";
import { activityTool, isDiffBlock, isExpanded, shownItems, toggleExpanded, toolIcon, toolMeta, toolMetaParts, toolVerb } from "./model";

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

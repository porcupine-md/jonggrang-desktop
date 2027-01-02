// Agent markdown (md-tables): GFM tables and the other blocks agents write, from real replies
// (md.entry.tsx: the user's screenshot table, a Claude summary, a Pi status table). The parse
// checks go through TextView.parse with agentMarkdown, exactly what the Conversation draws.
import { expect, open, test } from "nsh/test";
import { TextView, type TextViewBlock, type TextViewInline, type TextViewTable } from "nsh/base";
import { agentMarkdown, escapeCodePipes, hasMarkdown, hasTable, tableMarkdown } from "./markdown";
import { CLAUDE_REPLY, PI_REPLY, SHOT_TABLE } from "./mdSamples";

const ENTRY = "./md.entry.tsx";
const DESK = { width: 1280, height: 900, platform: "linux" as const };

const OPTS = { preserveLineBreaks: true, math: false, html: false, images: false };
const parse = (md: string) => TextView.parse(agentMarkdown(md), OPTS).blocks;
const plain = (xs: TextViewInline[]): string =>
  xs.map((x) => (x.type === "text" ? x.text : x.type === "code" ? `\`${x.code}\`` : "content" in x && Array.isArray(x.content) ? plain(x.content) : "")).join("");
const tableOf = (blocks: TextViewBlock[]) => blocks.find((b) => b.type === "table") as ({ type: "table" } & TextViewTable) | undefined;
const cells = (t: TextViewTable) => [t.head.map((c) => plain(c.content)), ...(t.rows ?? []).map((r) => r.map((c) => plain(c.content)))];

test("the screenshot's table: header, rows, inline code cells, pipes in code and escaped pipes", () => {
  const t = tableOf(parse(SHOT_TABLE))!;
  expect(t).toBeTruthy();
  expect(cells(t)).toEqual([
    ["Endpoint", "Hasil"],
    ["`/add`", '`{"result": 5}` ✓'],
    ["`/sub?a=&b=`", '`{"error": "missing a or b"}` (400) ✓'],
    ["`/div` dengan `b=0`", "400, bukan 500 ✓"],
    ["`a | b` di dalam kode", "pipa tetap di satu sel"],
    ["escaped | pipe", "ok"],
  ]);
  // **400** stays bold inside its cell.
  expect(t.rows![2][1].content[0]).toEqual({ type: "strong", content: [{ type: "text", text: "400" }] });
  // The paragraph before it is its own block.
  expect(parse(SHOT_TABLE)[0].type).toBe("paragraph");
});

test("alignment, no outer pipes, short and long rows (Pi's table)", () => {
  const claude = tableOf(parse(CLAUDE_REPLY))!;
  expect(claude.align).toEqual(["left", "center", "right"]);
  const pi = tableOf(parse(PI_REPLY))!;
  expect(cells(pi)).toEqual([
    ["Service", "Port", "State"],
    ["api", "8080", "up"],
    ["worker", "—", "down restarting"],
    ["web", "3000", ""],
  ]);
  // A long row keeps the header's column count (GFM drops the extra cells).
  expect(cells(tableOf(parse("| a | b |\n|---|---|\n| 1 | 2 | 3 |"))!)).toEqual([["a", "b"], ["1", "2"]]);
});

test("code pipes are escaped only inside table rows, never in fences or prose", () => {
  expect(escapeCodePipes("| `a | b` | `c` |")).toBe("| `a \\| b` | `c` |");
  expect(escapeCodePipes("| ``x | `y` `` | z |")).toBe("| ``x \\| `y` `` | z |");
  expect(escapeCodePipes("| `a \\| b` | unclosed ` | x |")).toBe("| `a \\| b` | unclosed ` | x |");
  const fenced = "```\n| `a | b` |\n|---|\n```";
  expect(agentMarkdown(fenced)).toBe(fenced);
  expect(agentMarkdown("use `a | b` here")).toBe("use `a | b` here");
  expect(agentMarkdown("| h |\n|---|\n| `a | b` |\n\nafter `c | d`")).toBe("| h |\n|---|\n| `a \\| b` |\n\nafter `c | d`");
});

test("the other blocks agents write: task list, nested list, quote, rule, links, strikethrough, fence", () => {
  const b = parse(CLAUDE_REPLY);
  expect(b.map((x) => x.type)).toEqual(["heading", "paragraph", "list", "blockquote", "rule", "table", "codeBlock"]);
  const list = b[2] as Extract<TextViewBlock, { type: "list" }>;
  expect(list.items.map((i) => i.checked)).toEqual([true, true, false]);
  const nested = list.items[2].children.find((c) => c.type === "list") as Extract<TextViewBlock, { type: "list" }>;
  expect(nested.items.length).toBe(2);
  const para = b[1] as Extract<TextViewBlock, { type: "paragraph" }>;
  expect(para.content.find((x) => x.type === "link")).toMatchObject({ type: "link", url: "https://github.com/example/app/pull/42" });
  const quote = b[3] as Extract<TextViewBlock, { type: "blockquote" }>;
  const qp = quote.children[0] as Extract<TextViewBlock, { type: "paragraph" }>;
  expect(qp.content.some((x) => x.type === "strikethrough")).toBe(true);
  expect(b[6]).toMatchObject({ type: "codeBlock", language: "ts" });
});

test("hasMarkdown: tables once the delimiter arrives, quotes, rules, links, strikethrough", () => {
  expect(hasMarkdown(SHOT_TABLE)).toBe(true);
  expect(hasMarkdown(PI_REPLY)).toBe(true);
  // Streaming: the header alone is plain text until the delimiter row arrives.
  expect(hasTable("| Step | Result |")).toBe(false);
  expect(hasMarkdown("| Step | Result |")).toBe(false);
  expect(hasTable("| Step | Result |\n|---|---|")).toBe(true);
  expect(hasTable("```\n| a |\n|---|\n```")).toBe(false);
  expect(hasMarkdown("> quoted line")).toBe(true);
  expect(hasMarkdown("above\n\n---\n\nbelow")).toBe(true);
  expect(hasMarkdown("see [docs](https://x.dev)")).toBe(true);
  expect(hasMarkdown("see https://x.dev")).toBe(true);
  expect(hasMarkdown("~~old~~ new")).toBe(true);
  expect(hasMarkdown("Just a sentence. With 2 parts.")).toBe(false);
  expect(hasMarkdown("a > b and 3 - 2")).toBe(false);
});

test("tableMarkdown writes a parsed table back as GFM that parses to the same table", () => {
  const t = tableOf(parse(SHOT_TABLE))!;
  const md = tableMarkdown(t);
  expect(md.split("\n").slice(0, 3)).toEqual(["| Endpoint | Hasil |", "| --- | --- |", '| `/add` | `{"result": 5}` ✓ |']);
  expect(md).toContain("| `a \\| b` di dalam kode |");
  expect(md).toContain("**400**");
  expect(cells(tableOf(parse(md))!)).toEqual(cells(t));
  const c = tableOf(parse(CLAUDE_REPLY))!;
  expect(tableMarkdown(c).split("\n")[1]).toBe("| :--- | :---: | ---: |");
});

test("Conversation draws tables natively, copies them as markdown, opens links", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:tx-markdown");
  // No raw pipes: every reply with a table is a TextView, the cells are texts.
  const all = app.texts("id:conversation").join("\n");
  expect(all).toContain("Endpoint");
  expect(all).toContain("/sub?a=&b=");
  expect(all).not.toContain("|---|");
  expect(all).not.toContain("| Endpoint |");
  // Four replies, four tables, each with Copy as markdown.
  expect(app.count("id:tx-markdown")).toBe(4);
  expect(app.count("id:tx-md-table-copy")).toBe(4);
  await app.press("id:tx-md-table-copy >> nth=0");
  expect(app.clipboard()?.split("\n")[0]).toBe("| Endpoint | Hasil |");
  // The link opens outside the app.
  await app.press("text:the PR");
  expect(app.openedUrls()).toContain("https://github.com/example/app/pull/42");
  await app.dispose();
});

test("streaming: the header alone stays a paragraph, the table appears with the delimiter row", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:tx-markdown");
  for (let i = 0; i < 3; i++) await app.press("id:stream-next");
  await app.waitFor("text:3");
  expect(app.count("id:tx-markdown")).toBe(4);
  expect(app.texts("id:conversation").join("\n")).toContain("| Step | Result |");
  await app.press("id:stream-next");
  await app.waitUntil(() => app.count("id:tx-markdown") === 5);
  expect(app.texts("id:conversation").join("\n")).not.toContain("| Step | Result |");
  await app.press("id:stream-next");
  await app.press("id:stream-next");
  await app.waitUntil(() => app.texts("id:conversation").join("\n").includes("12 passed"));
  await app.dispose();
});

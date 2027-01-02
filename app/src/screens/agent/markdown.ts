// Assistant markdown for the Conversation. Drawing is NSH's TextView (MarkdownView.tsx): CommonMark +
// GFM tables, task lists, strikethrough, quotes, rules, links. This module holds the pure parts:
// `hasMarkdown` (draw as markdown or as one plain text), `agentMarkdown` (the source as TextView
// should read it) and `tableMarkdown` (a parsed table back to GFM, for "Copy as markdown").
// `mdSpans` / `markdownBlocks` are the earlier hand parser (v5 real-host round, v6 F14), kept for
// callers and tests that read blocks without drawing.
import type { TextViewInline, TextViewTable } from "nsh/base";

/** A run of inline text: plain, **bold**, `code`, or bold code (`**`x`**`). */
export interface MdSpan {
  text: string;
  bold?: boolean;
  code?: boolean;
}

/** A block of assistant markdown. */
export type MdBlock =
  | { type: "heading"; level: number; spans: MdSpan[] }
  | { type: "para"; spans: MdSpan[] }
  | { type: "list"; ordered: boolean; items: { marker: string; spans: MdSpan[] }[] }
  | { type: "code"; lang: string | null; text: string };

const CODE = /`[^`\n]+`/g;
const BOLD = /\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g;

/**
 * Inline markdown. `code` is literal (no bold inside it), but bold may wrap code:
 * `**`--json`:**` is a bold run holding a bold code span. Code spans are masked first, so `**`
 * inside code never opens bold, then bold ranges are found on the masked text.
 */
export function mdSpans(text: string): MdSpan[] {
  const codes: [number, number][] = [];
  for (const m of text.matchAll(CODE)) codes.push([m.index!, m.index! + m[0].length]);
  let masked = text;
  for (const [a, b] of codes) masked = masked.slice(0, a) + "x".repeat(b - a) + masked.slice(b);
  /** Bold ranges: [open marker start, inner start, inner end, close marker end]. */
  const bolds: [number, number, number, number][] = [];
  for (const m of masked.matchAll(BOLD)) {
    const a = m.index!;
    const b = a + m[0].length;
    bolds.push([a, a + 2, b - 2, b]);
  }
  const out: MdSpan[] = [];
  const push = (sp: MdSpan) => {
    if (!sp.text) return;
    const last = out[out.length - 1];
    if (last && !last.code && !sp.code && !!last.bold === !!sp.bold) last.text += sp.text;
    else out.push(sp);
  };
  const boldAt = (i: number) => bolds.some(([, s, e]) => i >= s && i < e);
  const isMarker = (i: number) => bolds.some(([a, s, e, b]) => (i >= a && i < s) || (i >= e && i < b));
  let i = 0;
  while (i < text.length) {
    const code = codes.find(([a]) => a === i);
    if (code) {
      const sp: MdSpan = { text: text.slice(code[0] + 1, code[1] - 1), code: true };
      if (boldAt(i)) sp.bold = true;
      out.push(sp);
      i = code[1];
      continue;
    }
    if (isMarker(i)) {
      i++;
      continue;
    }
    // A plain run up to the next code span or marker boundary.
    let j = i + 1;
    while (j < text.length && !codes.some(([a]) => a === j) && !isMarker(j) && boldAt(j) === boldAt(i)) j++;
    push(boldAt(i) ? { text: text.slice(i, j), bold: true } : { text: text.slice(i, j) });
    i = j;
  }
  return out;
}

/** A list item's source text, so a wrapped continuation line re-parses the whole item. */
const rawItem = new WeakMap<object, string>();

const LIST_ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;

/** Assistant text as blocks: `#` headings, `-`/`1.` lists, ``` fences (mono), paragraphs. */
export function markdownBlocks(text: string): MdBlock[] {
  const out: MdBlock[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: "para", spans: mdSpans(para.join("\n")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i])) body.push(lines[i++]);
      out.push({ type: "code", lang: fence[2] || null, text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      out.push({ type: "heading", level: h[1].length, spans: mdSpans(h[2]) });
      continue;
    }
    const li = LIST_ITEM.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const marker = ordered ? li[2].replace(")", ".") : "•";
      const last = out[out.length - 1];
      const item = { marker: li[1].length >= 2 && !ordered ? "◦" : marker, spans: mdSpans(li[3]) };
      rawItem.set(item, li[3]);
      if (last && last.type === "list" && last.ordered === ordered) last.items.push(item);
      else out.push({ type: "list", ordered, items: [item] });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // A wrapped list item's continuation line joins that item.
    const last = out[out.length - 1];
    if (!para.length && last && last.type === "list" && /^\s{2,}\S/.test(line)) {
      const it = last.items[last.items.length - 1];
      const raw = `${rawItem.get(it) ?? ""} ${line.trim()}`;
      rawItem.set(it, raw);
      it.spans = mdSpans(raw);
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/** A GFM table's delimiter row: `|---|:--:|`, `--- | ---:` (with at least one pipe). */
const DELIM_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const isDelimRow = (line: string): boolean => line.includes("|") && DELIM_ROW.test(line);
const FENCE = /^\s*(`{3,}|~{3,})/;

/** Walks lines outside ``` / ~~~ fences: `fn(i, lines)` for each. */
function outsideFences(text: string, fn: (i: number, lines: string[]) => void): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]);
    if (f) {
      const ch = f[1][0];
      fence = fence === null ? ch : fence === ch ? null : fence;
      fn(-1, lines);
      continue;
    }
    if (fence === null) fn(i, lines);
  }
  return lines;
}

/** Line i starts a GFM table: it has a pipe and the next line is a delimiter row. */
const tableStart = (lines: string[], i: number) => lines[i].includes("|") && i + 1 < lines.length && isDelimRow(lines[i + 1]);

/** The text holds a GFM table (outside fences) whose delimiter row has arrived. */
export function hasTable(text: string): boolean {
  let found = false;
  outsideFences(text, (i, lines) => {
    if (i >= 0 && tableStart(lines, i)) found = true;
  });
  return found;
}

/** The text has markdown worth rendering (else it is drawn as one plain paragraph): headings, lists
 * and task lists, fences, `code`, **bold**, ~~strike~~, links and URLs, quotes, rules, tables. A
 * table counts only once its delimiter row arrived, so a streaming header alone stays plain text. */
export const hasMarkdown = (text: string): boolean =>
  /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s|```|~~~|>\s?\S|(-{3,}|\*{3,}|_{3,})\s*(\n|$))|`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/\S/.test(text) ||
  hasTable(text);

/** One table row with each `|` inside a code span escaped (`\|`), so GFM keeps it in its cell. */
export function escapeCodePipes(row: string): string {
  let out = "";
  let i = 0;
  while (i < row.length) {
    const c = row[i];
    if (c === "\\") {
      out += row.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (c !== "`") {
      out += c;
      i++;
      continue;
    }
    let n = 0;
    while (row[i + n] === "`") n++;
    // The closing run: exactly n backticks.
    let close = -1;
    for (let j = i + n; j < row.length; ) {
      if (row[j] !== "`") {
        j++;
        continue;
      }
      let m = 0;
      while (row[j + m] === "`") m++;
      if (m === n) {
        close = j;
        break;
      }
      j += m;
    }
    if (close === -1) {
      out += row.slice(i, i + n);
      i += n;
      continue;
    }
    let body = "";
    for (let k = i + n; k < close; k++) body += row[k] === "|" && row[k - 1] !== "\\" ? "\\|" : row[k];
    out += row.slice(i, i + n) + body + row.slice(close, close + n);
    i = close + n;
  }
  return out;
}

/**
 * The source as TextView should read it. GFM splits a table row at every unescaped `|`, even in a
 * code span, so an agent's `` `a | b` `` cell broke in two: inside table rows (outside fences)
 * those pipes are escaped. Everything else is passed through as written.
 */
export function agentMarkdown(text: string): string {
  let inTable = false;
  return outsideFences(text, (i, lines) => {
    if (i < 0) {
      inTable = false;
      return;
    }
    if (!lines[i].trim()) inTable = false;
    else if (!inTable && tableStart(lines, i)) inTable = true;
    if (inTable && lines[i].includes("`")) lines[i] = escapeCodePipes(lines[i]);
  }).join("\n");
}

/** Inline content back to markdown, pipes escaped (for a table cell). */
function inlineMarkdown(xs: TextViewInline[]): string {
  return xs
    .map((x): string => {
      switch (x.type) {
        case "text":
          return x.text.replace(/\|/g, "\\|");
        case "code": {
          const tick = x.code.includes("`") ? "``" : "`";
          const pad = x.code.startsWith("`") || x.code.endsWith("`") ? " " : "";
          return `${tick}${pad}${x.code.replace(/\|/g, "\\|")}${pad}${tick}`;
        }
        case "strong":
          return `**${inlineMarkdown(x.content)}**`;
        case "emphasis":
          return `*${inlineMarkdown(x.content)}*`;
        case "strikethrough":
          return `~~${inlineMarkdown(x.content)}~~`;
        case "link":
          return `[${inlineMarkdown(x.content)}](${x.url})`;
        case "keyboard":
          return x.text;
        case "math":
          return `$${x.tex}$`;
        case "break":
          return "<br>";
        case "footnoteReference":
          return `[^${x.label}]`;
        default:
          return "content" in x && Array.isArray(x.content) ? inlineMarkdown(x.content) : "";
      }
    })
    .join("");
}

const ALIGN_ROW = { none: "---", left: ":---", center: ":---:", right: "---:" } as const;

/** A parsed table as GFM: header, delimiter row with each column's alignment, body rows. */
export function tableMarkdown(t: TextViewTable): string {
  const rows = t.rows ?? [];
  const cols = Math.max(t.head.length, t.align?.length ?? 0, ...rows.map((r) => r.length));
  const row = (cells: { content: TextViewInline[] }[]) =>
    `| ${Array.from({ length: cols }, (_, i) => (cells[i] ? inlineMarkdown(cells[i].content) : "")).join(" | ")} |`;
  const align = `| ${Array.from({ length: cols }, (_, i) => ALIGN_ROW[t.align?.[i] ?? "none"]).join(" | ")} |`;
  return [row(t.head), align, ...rows.map(row)].join("\n");
}


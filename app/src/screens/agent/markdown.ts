// Assistant markdown for the Conversation (v5 real-host round, v6 F14): inline spans (**bold**,
// `code`, and bold around code) and blocks (headings, lists, ``` fences, paragraphs). Pure, so
// transcript.test.tsx checks it without drawing.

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

/** The text has markdown worth rendering (else it is drawn as one plain paragraph). */
export const hasMarkdown = (text: string): boolean => /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s|```|~~~)|`[^`\n]+`|\*\*[^*\n]+\*\*/.test(text);


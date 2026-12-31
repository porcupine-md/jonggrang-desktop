// A small VT parser for the live pane stream. The host sends a snapshot
// (ANSI rows of history and screen, the cursor) and then raw output. `VtScreen`
// keeps a grid at the HOST's size (cols × rows) and applies that output: SGR
// colours / bold / dim / italic / underline / inverse, cursor moves, erase,
// insert/delete, scroll regions and the alternate screen. Watching never
// resizes the host pane, so the grid is not the Terminal widget's grid.
//
// `TerminalRenderer` then shows the model in the NSH Terminal as plain flowing
// lines (history, then the screen), each with its own SGR. It rewrites only
// from the first line that changed when that line is still on the Terminal's
// visible screen, else it resets and writes everything again. The Terminal
// maps the 16 ANSI colours to theme tokens through its `palette`
// (`ansiPalette`); 256 and 24-bit colours pass through.
//
// No UI here: unit-tested in vt.test.tsx.

/** Default colour (the palette's foreground / background). */
export const DEFAULT = -1;
/** A 24-bit colour is `RGB | (r << 16 | g << 8 | b)`; 0..255 are palette colours. */
const RGB = 0x1000000;

export const BOLD = 1;
export const DIM = 2;
export const ITALIC = 4;
export const UNDERLINE = 8;
export const INVERSE = 16;
export const HIDDEN = 32;
export const STRIKE = 64;

export interface Style {
  fg: number;
  bg: number;
  flags: number;
}

/** One cell: its text ("" for the right half of a wide character) and style. */
export interface Cell extends Style {
  ch: string;
}

export type Line = Cell[];

const PLAIN: Style = { fg: DEFAULT, bg: DEFAULT, flags: 0 };

/** Cells a character takes: 0 (combining, joiners, variation selectors), 2 (CJK, emoji), else 1. */
export function charCells(cp: number): number {
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2;
  return 1;
}

const blank = (s: Style): Cell => ({ ch: " ", fg: s.fg, bg: s.bg, flags: 0 });
const blankLine = (cols: number, s: Style = PLAIN): Line => Array.from({ length: cols }, () => blank(s));

// ------------------------------------------------------------------ theme

/**
 * The 16 ANSI colours (8 normal, then bright) as theme tokens
 * (docs/design/tokens.md). The normal red / green / yellow / blue / cyan are
 * the v3 tones (`tone-red` …), as the v3 mockups draw diffs and prompts: the
 * Catppuccin pastels (`err`, `ok` …) read as near-white on the dark surface,
 * so a green `+` diff line looked untinted. The bright colours keep the
 * pastels. Black/white are surfaces in dark and text tones in light, magenta
 * is `review` (mauve).
 */
export const ANSI_TOKENS: Record<"dark" | "light", readonly string[]> = {
  dark: [
    "surface1", "tone-red", "tone-green", "tone-amber", "tone-blue", "review", "tone-teal", "subtext",
    "muted-foreground", "err", "ok", "warn", "info", "review", "agent-name", "foreground",
  ],
  light: [
    "subtext", "tone-red", "tone-green", "tone-amber", "tone-blue", "review", "tone-teal", "surface1",
    "muted-foreground", "err", "ok", "warn", "info", "review", "agent-name", "surface0",
  ],
};

/** The Terminal `palette` for a colour scheme, given a token lookup (`token`). */
export function ansiPalette(scheme: "dark" | "light", lookup: (name: string) => string) {
  return {
    foreground: lookup("foreground"),
    background: lookup("background"),
    ansi: ANSI_TOKENS[scheme].map(lookup),
  };
}

// ------------------------------------------------------------------ SGR

/** SGR parameters → new style. Handles `38;5;n`, `38;2;r;g;b` and their `:` forms. */
export function applySgr(style: Style, params: string): Style {
  const s = { ...style };
  const list = params === "" ? ["0"] : params.split(";");
  for (let i = 0; i < list.length; i++) {
    const sub = list[i].split(":");
    const p = sub[0] === "" ? 0 : Number(sub[0]);
    const ext = (): number => {
      // `38:5:n` / `38:2::r:g:b` / `38:2:r:g:b`, else `38;5;n` / `38;2;r;g;b`.
      const nums = sub.length > 1 ? sub.slice(1) : list.slice(i + 1);
      const mode = Number(nums[0]);
      if (mode === 5) {
        if (sub.length === 1) i += 2;
        return Math.max(0, Math.min(255, Number(nums[1]) || 0));
      }
      if (mode === 2) {
        let rgb = nums.slice(1);
        if (sub.length > 1 && rgb.length === 4) rgb = rgb.slice(1); // colour-space id
        if (sub.length === 1) i += 4;
        const [r, g, b] = rgb.map((x) => Math.max(0, Math.min(255, Number(x) || 0)));
        return RGB | (r << 16) | (g << 8) | b;
      }
      return DEFAULT;
    };
    if (p === 0) Object.assign(s, PLAIN);
    else if (p === 1) s.flags |= BOLD;
    else if (p === 2) s.flags |= DIM;
    else if (p === 3) s.flags |= ITALIC;
    else if (p === 4) s.flags = sub[1] === "0" ? s.flags & ~UNDERLINE : s.flags | UNDERLINE;
    else if (p === 7) s.flags |= INVERSE;
    else if (p === 8) s.flags |= HIDDEN;
    else if (p === 9) s.flags |= STRIKE;
    else if (p === 22) s.flags &= ~(BOLD | DIM);
    else if (p === 23) s.flags &= ~ITALIC;
    else if (p === 24) s.flags &= ~UNDERLINE;
    else if (p === 27) s.flags &= ~INVERSE;
    else if (p === 28) s.flags &= ~HIDDEN;
    else if (p === 29) s.flags &= ~STRIKE;
    else if (p >= 30 && p <= 37) s.fg = p - 30;
    else if (p === 38) s.fg = ext();
    else if (p === 39) s.fg = DEFAULT;
    else if (p >= 40 && p <= 47) s.bg = p - 40;
    else if (p === 48) s.bg = ext();
    else if (p === 49) s.bg = DEFAULT;
    else if (p >= 90 && p <= 97) s.fg = p - 90 + 8;
    else if (p >= 100 && p <= 107) s.bg = p - 100 + 8;
  }
  return s;
}

function colourSgr(c: number, base: number): string {
  if (c === DEFAULT) return String(base + 9);
  if (c >= RGB) return `${base + 8};2;${(c >> 16) & 255};${(c >> 8) & 255};${c & 255}`;
  if (c < 8) return String(base + c);
  if (c < 16) return String(base + 60 + c - 8);
  return `${base + 8};5;${c}`;
}

/** The SGR sequence that sets `s` from a reset state. */
export function styleSgr(s: Style): string {
  const p = ["0"];
  if (s.flags & BOLD) p.push("1");
  if (s.flags & DIM) p.push("2");
  if (s.flags & ITALIC) p.push("3");
  if (s.flags & UNDERLINE) p.push("4");
  if (s.flags & INVERSE) p.push("7");
  if (s.flags & HIDDEN) p.push("8");
  if (s.flags & STRIKE) p.push("9");
  if (s.fg !== DEFAULT) p.push(colourSgr(s.fg, 30));
  if (s.bg !== DEFAULT) p.push(colourSgr(s.bg, 40));
  return `\x1b[${p.join(";")}m`;
}

const sameStyle = (a: Style, b: Style) => a.fg === b.fg && a.bg === b.bg && a.flags === b.flags;
const isBlank = (c: Cell) => c.ch === " " && c.bg === DEFAULT && !(c.flags & (INVERSE | UNDERLINE | STRIKE));

/** A line as text plus SGR, trailing blanks dropped, ending in the default style. */
export function renderLine(line: Line): string {
  return renderCells(line, 0, line.length);
}

/** Cells [start, end) of a line as text plus SGR (a soft-wrapped row), trailing blanks dropped. */
export function renderCells(line: Line, start: number, end: number): string {
  end = Math.min(end, line.length);
  while (end > start && isBlank(line[end - 1])) end--;
  let out = "";
  let cur: Style = PLAIN;
  for (let i = start; i < end; i++) {
    const c = line[i];
    if (c.ch === "") continue;
    if (!sameStyle(c, cur)) {
      out += styleSgr(c);
      cur = c;
    }
    out += c.ch;
  }
  if (!sameStyle(cur, PLAIN)) out += "\x1b[0m";
  return out;
}

/** Cells a line takes on a Terminal: up to its last cell that is not blank. */
export function lineWidth(line: Line): number {
  let end = line.length;
  while (end > 0 && isBlank(line[end - 1])) end--;
  return end;
}

/** A line's plain text, trailing spaces dropped. */
export function lineText(line: Line): string {
  return line.map((c) => c.ch).join("").replace(/\s+$/, "");
}

// ------------------------------------------------------------------ soft wrap

/** Something with a character per cell: a VtScreen Line, or `textCells` of a string ("" = the right half of a wide character). */
type CellLike = { ch: string };

const isBoxChar = (ch: string) => {
  const cp = ch.codePointAt(0) ?? 0;
  return cp >= 0x2500 && cp <= 0x257f;
};
const RULE_CHARS = new Set(["─", "━", "═", "╌", "╍", "┄", "┅", "┈", "┉"]);

/** A string as one cell per column (wide characters take two, combining marks join the one before). */
export function textCells(line: string): CellLike[] {
  const cells: CellLike[] = [];
  for (const ch of line) {
    const w = charCells(ch.codePointAt(0)!);
    if (w === 0 && cells.length) cells[cells.length - 1] = { ch: cells[cells.length - 1].ch + ch };
    else {
      cells.push({ ch });
      if (w === 2) cells.push({ ch: "" });
    }
  }
  return cells;
}

/** Only horizontal rule characters (Claude Code's ──── above the prompt): cut to the width, never scrolled. */
function isRule(cells: CellLike[], width: number): boolean {
  let n = 0;
  for (let i = 0; i < width; i++) {
    const ch = cells[i].ch;
    if (ch === " ") continue;
    if (!RULE_CHARS.has(ch)) return false;
    n++;
  }
  return n > 0;
}

/**
 * A row drawn with box characters (a permission box, a table): two or more
 * of them, and not a bare rule. Soft wrap leaves it whole, so its borders
 * line up; the terminal is as wide as the widest such row and scrolls.
 */
export function isBoxRow(cells: CellLike[], width = cells.length): boolean {
  let n = 0;
  for (let i = 0; i < width && n < 2; i++) if (isBoxChar(cells[i].ch)) n++;
  return n >= 2 && !isRule(cells, width);
}

/**
 * A line's gutter: leading blanks plus a line number with its `|` / `±`
 * (`  22 +   code`, `  48|   code`) or a bullet (`⏺ `, `  ⎿  `, `- `).
 * Its characters are all one cell wide, so its length is its cells.
 */
const GUTTER = /^ *(?:\d+ *[|│]? *[+-]? +|[⏺●⎿•✻*+>❯›-] +)?/;

/**
 * Columns a wrapped line's continuation rows are indented by: under the text
 * after its gutter (see GUTTER), never more than half of `wrap`.
 */
export function hangIndent(cells: CellLike[], width: number, wrap: number): number {
  let head = "";
  for (let i = 0; i < Math.min(width, 32); i++) head += cells[i].ch || "\0";
  const n = GUTTER.exec(head)![0].length;
  return n >= width ? 0 : Math.min(n, Math.floor(wrap / 2));
}

/**
 * Soft wrap: the cell ranges [start, end) a line is shown as. The first row
 * is at most `wrap` columns, the rest `wrap - hang` (they are drawn after
 * `hang` spaces: a hanging indent, see hangIndent). Breaks at the last space
 * that leaves a row at least a third full (the space is dropped), else
 * mid-word, never inside a wide character. Box rows stay one row; a bare rule
 * is cut to `wrap`. `width` is the line's width without trailing blanks.
 */
export function wrapSegments(cells: CellLike[], width: number, wrap: number, hang = 0): [number, number][] {
  if (wrap <= 0 || width <= wrap) return [[0, width]];
  if (isRule(cells, width)) return [[0, wrap]];
  if (isBoxRow(cells, width)) return [[0, width]];
  const out: [number, number][] = [];
  hang = Math.max(0, Math.min(hang, wrap - 1));
  let s = 0;
  let room = wrap;
  while (width - s > room) {
    const least = Math.floor(room / 3);
    let e = s + room;
    let b = e;
    while (b > s + least && cells[b].ch !== " ") b--;
    if (b > s + least) {
      out.push([s, b]);
      s = b + 1;
    } else {
      while (e > s + 1 && cells[e].ch === "") e--;
      out.push([s, e]);
      s = e;
    }
    room = wrap - hang;
  }
  out.push([s, width]);
  return out;
}

/** A line's soft-wrap rows with their hanging indent (see wrapSegments, hangIndent). */
export function wrapRows(cells: CellLike[], width: number, wrap: number): { segs: [number, number][]; hang: number } {
  if (wrap <= 0 || width <= wrap) return { segs: [[0, width]], hang: 0 };
  const hang = hangIndent(cells, width, wrap);
  return { segs: wrapSegments(cells, width, wrap, hang), hang };
}

/** Plain text soft-wrapped to `wrap` columns, continuation rows under the text (see wrapRows). */
export function softWrapText(text: string, wrap: number): string {
  if (wrap <= 0) return text;
  return text
    .split("\n")
    .map((line) => {
      const cells = textCells(line.replace(/\s+$/, ""));
      const { segs, hang } = wrapRows(cells, cells.length, wrap);
      return segs.map(([a, b], k) => (k ? " ".repeat(hang) : "") + cells.slice(a, b).map((c) => c.ch).join("")).join("\n");
    })
    .join("\n");
}

/** Columns of the widest row soft wrap leaves whole (box rows): the terminal must be this wide. */
export function unwrappedCols(text: string): number {
  let m = 0;
  for (const line of text.split("\n")) {
    const cells = textCells(line.replace(/\s+$/, ""));
    if (cells.length > m && isBoxRow(cells)) m = cells.length;
  }
  return m;
}

// ------------------------------------------------------------------ screen

export interface Snapshot {
  cols: number;
  rows: number;
  alternate_screen?: boolean;
  cursor?: { x: number; y: number; visible?: boolean } | null;
  scrollback: string;
  screen: string;
}

type ParseState = "ground" | "esc" | "csi" | "osc" | "str" | "charset";

/** The host pane's screen, history and cursor, driven by its output. */
export class VtScreen {
  cols: number;
  rows: number;
  /** Lines scrolled off the top of the main screen, oldest first. */
  history: Line[] = [];
  maxHistory: number;
  /** The alternate screen is showing (full-screen programs). */
  alternate = false;
  cursorVisible = true;
  title = "";
  private main: Line[];
  private alt: Line[];
  private x = 0;
  private y = 0;
  private style: Style = { ...PLAIN };
  private saved = { x: 0, y: 0, style: { ...PLAIN } };
  private top = 0;
  private bottom: number;
  private autowrap = true;
  private state: ParseState = "ground";
  private buf = "";
  /** Bumped by every change; the renderer and the UI compare it. */
  version = 0;

  constructor(cols = 80, rows = 24, maxHistory = 5000) {
    this.cols = Math.max(1, cols);
    this.rows = Math.max(1, rows);
    this.maxHistory = maxHistory;
    this.main = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.alt = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.bottom = this.rows - 1;
  }

  /** The rows on screen now (main or alternate). */
  get screen(): Line[] {
    return this.alternate ? this.alt : this.main;
  }

  get cursor(): { x: number; y: number } {
    return { x: Math.min(this.x, this.cols - 1), y: this.y };
  }

  /** Starts over from a stream snapshot. */
  loadSnapshot(s: Snapshot): void {
    this.cols = Math.max(1, s.cols);
    this.rows = Math.max(1, s.rows);
    this.main = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.alt = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.top = 0;
    this.bottom = this.rows - 1;
    this.state = "ground";
    this.buf = "";
    this.autowrap = true;
    this.alternate = !!s.alternate_screen;
    this.history = s.scrollback ? s.scrollback.split("\n").map((r) => this.parseRow(r)) : [];
    this.trimHistory();
    const rows = s.screen ? s.screen.split("\n") : [];
    rows.slice(0, this.rows).forEach((r, i) => (this.screen[i] = this.parseRow(r)));
    this.style = { ...PLAIN };
    this.x = clampN(s.cursor?.x ?? 0, 0, this.cols - 1);
    this.y = clampN(s.cursor?.y ?? 0, 0, this.rows - 1);
    this.cursorVisible = s.cursor?.visible ?? true;
    this.version++;
  }

  /** Older history from pane_read (ANSI rows, oldest first) goes above what we have. */
  prependHistory(rows: string[]): void {
    if (!rows.length) return;
    this.history = [...rows.map((r) => this.parseRow(r)), ...this.history];
    this.version++;
  }

  /** One ANSI row (no cursor moves expected) as a line of this width. */
  parseRow(row: string): Line {
    const scratch = new VtScreen(this.cols, 1, 0);
    scratch.autowrap = false;
    scratch.write(row.replace(/[\r\n]/g, ""));
    return scratch.main[0];
  }

  /** The host resized the pane. */
  resize(cols: number, rows: number): void {
    cols = Math.max(1, cols);
    rows = Math.max(1, rows);
    const fit = (lines: Line[]) =>
      lines.map((l) => (l.length >= cols ? l.slice(0, cols) : [...l, ...blankLine(cols - l.length)]));
    this.main = fit(this.main);
    this.alt = fit(this.alt);
    this.history = this.history.map((l) => (l.length > cols ? l.slice(0, cols) : l));
    this.cols = cols;
    while (this.main.length > rows) {
      // Keep the cursor row: drop from the top (into history) while it is below.
      if (this.y > 0) {
        this.pushHistory(this.main.shift()!);
        this.y--;
      } else this.main.pop();
      if (this.alt.length > rows) this.alt.pop();
    }
    while (this.alt.length > rows) this.alt.pop();
    while (this.main.length < rows) this.main.push(blankLine(cols));
    while (this.alt.length < rows) this.alt.push(blankLine(cols));
    this.rows = rows;
    this.top = 0;
    this.bottom = rows - 1;
    this.x = Math.min(this.x, cols - 1);
    this.y = Math.min(this.y, rows - 1);
    this.version++;
  }

  /** Every line as plain text: history and screen (only the screen while alternate). */
  plainText(): string {
    const lines = (this.alternate ? this.alt : [...this.history, ...this.main]).map(lineText);
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines.join("\n");
  }

  /** What the renderer shows: history, then the screen down to its last used row or the cursor. */
  lines(): Line[] {
    const scr = this.screen;
    let last = scr.length - 1;
    while (last > this.y && scr[last].every(isBlank)) last--;
    const shown = scr.slice(0, last + 1);
    return this.alternate ? shown : [...this.history, ...shown];
  }

  /** Index (in `lines()`) of the cursor's line. */
  cursorLine(): number {
    return (this.alternate ? 0 : this.history.length) + this.y;
  }

  // ---------------------------------------------------------------- parser

  write(data: string): void {
    if (!data) return;
    for (const ch of data) this.feed(ch);
    this.version++;
  }

  private feed(ch: string): void {
    switch (this.state) {
      case "ground":
        return this.ground(ch);
      case "esc":
        return this.escape(ch);
      case "csi":
        if (ch >= "@" && ch <= "~") {
          this.state = "ground";
          this.csi(this.buf, ch);
        } else if (ch === "\x1b") {
          this.state = "esc";
        } else this.buf += ch;
        return;
      case "osc":
      case "str":
        if (ch === "\x07") return this.endString();
        if (this.buf.endsWith("\x1b") && ch === "\\") {
          this.buf = this.buf.slice(0, -1);
          return this.endString();
        }
        this.buf += ch;
        return;
      case "charset":
        this.state = "ground";
        return;
    }
  }

  private endString(): void {
    if (this.state === "osc") {
      const m = /^([02]);(.*)$/s.exec(this.buf);
      if (m) this.title = m[2];
    }
    this.state = "ground";
    this.buf = "";
  }

  private ground(ch: string): void {
    const code = ch.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) {
      if (ch === "\x1b") {
        this.state = "esc";
        this.buf = "";
      } else if (ch === "\r") this.x = 0;
      else if (ch === "\n" || ch === "\v" || ch === "\f") this.lineFeed();
      else if (ch === "\b") this.x = Math.max(0, Math.min(this.x, this.cols - 1) - 1);
      else if (ch === "\t") this.x = Math.min(this.cols - 1, (Math.floor(Math.min(this.x, this.cols - 1) / 8) + 1) * 8);
      return;
    }
    this.print(ch, code);
  }

  private print(ch: string, code: number): void {
    const w = charCells(code);
    const row = this.screen[this.y];
    if (w === 0) {
      const px = Math.min(this.x, this.cols) - 1;
      if (px >= 0) row[px] = { ...row[px], ch: row[px].ch + ch };
      return;
    }
    if (this.x + w > this.cols) {
      if (this.autowrap) {
        this.x = 0;
        this.lineFeed();
      } else this.x = this.cols - w;
    }
    const r = this.screen[this.y];
    // Writing over half of a wide character blanks its other half.
    if (r[this.x].ch === "" && this.x > 0) r[this.x - 1] = blank(this.style);
    if (w === 1 && this.x + 1 < this.cols && r[this.x + 1].ch === "") r[this.x + 1] = blank(this.style);
    r[this.x] = { ch, ...this.style };
    if (w === 2) r[this.x + 1] = { ch: "", ...this.style };
    this.x += w; // == cols: the next character wraps first
  }

  private escape(ch: string): void {
    this.state = "ground";
    if (ch === "[") {
      this.state = "csi";
      this.buf = "";
    } else if (ch === "]") {
      this.state = "osc";
      this.buf = "";
    } else if (ch === "P" || ch === "X" || ch === "^" || ch === "_") {
      this.state = "str";
      this.buf = "";
    } else if ("()*+-./#%".includes(ch)) this.state = "charset";
    else if (ch === "7") this.saveCursor();
    else if (ch === "8") this.restoreCursor();
    else if (ch === "D") this.lineFeed();
    else if (ch === "E") {
      this.x = 0;
      this.lineFeed();
    } else if (ch === "M") this.reverseIndex();
    else if (ch === "c") this.fullReset();
  }

  private csi(raw: string, final: string): void {
    const priv = /^[?>=<]/.test(raw) ? raw[0] : "";
    const body = (priv ? raw.slice(1) : raw).replace(/[ -/]+$/, "");
    if (final === "m") {
      if (!priv) this.style = applySgr(this.style, body);
      return;
    }
    const ps = body.split(";").map((p) => (p === "" ? NaN : Number(p.split(":")[0])));
    const n = (i: number, d = 1) => (Number.isFinite(ps[i]) && ps[i] > 0 ? ps[i] : d);
    const cx = () => Math.min(this.x, this.cols - 1);
    if (priv === "?") {
      if (final === "h" || final === "l") for (const p of ps) this.mode(p, final === "h");
      return;
    }
    if (priv) return;
    switch (final) {
      case "A":
        this.y = Math.max(this.y >= this.top ? this.top : 0, this.y - n(0));
        this.x = cx();
        break;
      case "B":
      case "e":
        this.y = Math.min(this.y <= this.bottom ? this.bottom : this.rows - 1, this.y + n(0));
        this.x = cx();
        break;
      case "C":
      case "a":
        this.x = Math.min(this.cols - 1, cx() + n(0));
        break;
      case "D":
        this.x = Math.max(0, cx() - n(0));
        break;
      case "E":
        this.y = Math.min(this.rows - 1, this.y + n(0));
        this.x = 0;
        break;
      case "F":
        this.y = Math.max(0, this.y - n(0));
        this.x = 0;
        break;
      case "G":
      case "`":
        this.x = clampN(n(0) - 1, 0, this.cols - 1);
        break;
      case "H":
      case "f":
        this.y = clampN(n(0) - 1, 0, this.rows - 1);
        this.x = clampN(n(1) - 1, 0, this.cols - 1);
        break;
      case "d":
        this.y = clampN(n(0) - 1, 0, this.rows - 1);
        this.x = cx();
        break;
      case "J":
        this.eraseDisplay(Number.isFinite(ps[0]) ? ps[0] : 0);
        break;
      case "K":
        this.eraseLine(Number.isFinite(ps[0]) ? ps[0] : 0);
        break;
      case "L":
        if (this.y >= this.top && this.y <= this.bottom) this.scrollDown(n(0), this.y);
        this.x = 0;
        break;
      case "M":
        if (this.y >= this.top && this.y <= this.bottom) this.scrollUp(n(0), this.y, false);
        this.x = 0;
        break;
      case "P": {
        const row = this.screen[this.y];
        const k = Math.min(n(0), this.cols - cx());
        row.splice(cx(), k);
        for (let i = 0; i < k; i++) row.push(blank(this.style));
        this.x = cx();
        break;
      }
      case "@": {
        const row = this.screen[this.y];
        const k = Math.min(n(0), this.cols - cx());
        row.splice(cx(), 0, ...blankLine(k, this.style));
        row.length = this.cols;
        this.x = cx();
        break;
      }
      case "X": {
        const row = this.screen[this.y];
        const x0 = cx();
        for (let i = x0; i < Math.min(this.cols, x0 + n(0)); i++) row[i] = blank(this.style);
        break;
      }
      case "S":
        this.scrollUp(n(0), this.top, true);
        break;
      case "T":
        this.scrollDown(n(0), this.top);
        break;
      case "r": {
        const t = n(0) - 1;
        const b = n(1, this.rows) - 1;
        if (t < b && b < this.rows) {
          this.top = t;
          this.bottom = b;
          this.x = 0;
          this.y = 0;
        }
        break;
      }
      case "s":
        this.saveCursor();
        break;
      case "u":
        this.restoreCursor();
        break;
    }
  }

  private mode(p: number, on: boolean): void {
    if (p === 25) this.cursorVisible = on;
    else if (p === 7) this.autowrap = on;
    else if (p === 1049 || p === 1047 || p === 47) {
      if (on === this.alternate) return;
      if (on) {
        if (p === 1049) this.saveCursor();
        this.alternate = true;
        this.alt = Array.from({ length: this.rows }, () => blankLine(this.cols));
      } else {
        this.alternate = false;
        if (p === 1049) this.restoreCursor();
      }
      this.top = 0;
      this.bottom = this.rows - 1;
    }
  }

  private saveCursor(): void {
    this.saved = { x: this.x, y: this.y, style: { ...this.style } };
  }

  private restoreCursor(): void {
    this.x = Math.min(this.saved.x, this.cols - 1);
    this.y = Math.min(this.saved.y, this.rows - 1);
    this.style = { ...this.saved.style };
  }

  private fullReset(): void {
    this.main = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.alt = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.history = [];
    this.alternate = false;
    this.style = { ...PLAIN };
    this.x = this.y = 0;
    this.top = 0;
    this.bottom = this.rows - 1;
    this.autowrap = true;
    this.cursorVisible = true;
  }

  private lineFeed(): void {
    if (this.y === this.bottom) this.scrollUp(1, this.top, true);
    else if (this.y < this.rows - 1) this.y++;
    if (this.x >= this.cols) this.x = this.cols - 1;
  }

  private reverseIndex(): void {
    if (this.y === this.top) this.scrollDown(1, this.top);
    else if (this.y > 0) this.y--;
  }

  /** Scrolls rows `from`..bottom up by `k`; lines leaving the top of the main screen go to history. */
  private scrollUp(k: number, from: number, keep: boolean): void {
    const scr = this.screen;
    for (let i = 0; i < k; i++) {
      const [gone] = scr.splice(from, 1);
      scr.splice(this.bottom, 0, blankLine(this.cols, this.style));
      if (keep && !this.alternate && from === 0) this.pushHistory(gone);
    }
  }

  private scrollDown(k: number, from: number): void {
    const scr = this.screen;
    for (let i = 0; i < k; i++) {
      scr.splice(this.bottom, 1);
      scr.splice(from, 0, blankLine(this.cols, this.style));
    }
  }

  private pushHistory(line: Line): void {
    this.history.push(line);
    this.trimHistory();
  }

  private trimHistory(): void {
    if (this.history.length > this.maxHistory) this.history.splice(0, this.history.length - this.maxHistory);
  }

  private eraseLine(mode: number): void {
    const row = this.screen[this.y];
    const x = Math.min(this.x, this.cols - 1);
    const [a, b] = mode === 1 ? [0, x + 1] : mode === 2 ? [0, this.cols] : [x, this.cols];
    for (let i = a; i < b; i++) row[i] = blank(this.style);
  }

  private eraseDisplay(mode: number): void {
    const scr = this.screen;
    if (mode === 3) {
      if (!this.alternate) this.history = [];
      return;
    }
    if (mode === 2) {
      for (let i = 0; i < this.rows; i++) scr[i] = blankLine(this.cols, this.style);
      return;
    }
    this.eraseLine(mode === 1 ? 1 : 0);
    const [a, b] = mode === 1 ? [0, this.y] : [this.y + 1, this.rows];
    for (let i = a; i < b; i++) scr[i] = blankLine(this.cols, this.style);
  }
}

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ------------------------------------------------------------------ renderer

/** What the renderer needs of a Terminal. */
export interface TermSink {
  write(data: string): void;
  reset(): void;
}

/**
 * Shows a VtScreen in a Terminal as flowing lines. Keeps what it wrote, where
 * the Terminal's cursor is and which written line is on the Terminal's top
 * row, so a change near the end is rewritten in place.
 */
export class TerminalRenderer {
  private written: string[] = [];
  /** Index of the written line the Terminal's cursor is on. */
  private at = 0;
  /** Index of the written line on the Terminal's top row. */
  private topLine = 0;
  private screen: VtScreen | null = null;
  /** The soft-wrap width of what was written (0 = none). */
  private wrap = 0;
  /** Full redraws so far (tests). */
  redraws = 0;

  /**
   * Brings the Terminal up to date with `vt`. `view` is the Terminal's own
   * grid; `force` (resize, wrap) redraws everything. In-place updates need
   * the Terminal to be at least as wide as the host, else lines wrap and the
   * row bookkeeping breaks: then every update redraws. `wrap` > 0 (phone
   * soft wrap) writes each line as its wrapSegments rows: the bookkeeping is
   * then per row, and the Terminal need only be as wide as the widest row.
   */
  render(term: TermSink, vt: VtScreen, view: { cols: number; rows: number }, force = false, wrap = 0): void {
    const lines = vt.lines();
    // Rows to write: a host line each, or (soft wrap) its wrapSegments.
    const rows = lines.map((l) => (wrap > 0 ? wrapRows(l, lineWidth(l), wrap) : { segs: [[0, l.length]] as [number, number][], hang: 0 }));
    const segs = rows.map((r) => r.segs);
    const next: string[] = [];
    const starts: number[] = [];
    let need = wrap > 0 ? 0 : vt.cols;
    lines.forEach((l, i) => {
      starts.push(next.length);
      const pad = " ".repeat(rows[i].hang);
      segs[i].forEach(([a, b], k) => {
        next.push((k ? pad : "") + renderCells(l, a, b));
        if (wrap > 0) need = Math.max(need, b - a + (k ? rows[i].hang : 0));
      });
    });
    const viewRows = Math.max(1, view.rows);
    const canPatch = !force && this.screen === vt && wrap === this.wrap && view.cols >= need && this.written.length > 0;
    this.wrap = wrap;
    let d = 0;
    const n = Math.min(next.length, this.written.length);
    while (d < n && next[d] === this.written[d]) d++;
    let out = "";
    const same = d === next.length && d === this.written.length;
    if (canPatch && !same && d >= this.topLine) {
      if (d < next.length) {
        if (d < this.written.length) out += this.moveTo(d, viewRows);
        else out += this.moveTo(d - 1, viewRows) + this.newline(viewRows);
        out += `\r${next[d]}\x1b[K`;
        for (let i = d + 1; i < next.length; i++) out += this.newline(viewRows) + `\r${next[i]}\x1b[K`;
        if (next.length < this.written.length) out += "\x1b[J";
      } else {
        // Only lines removed at the end: erase from the first one gone.
        out += this.moveTo(d, viewRows) + "\r\x1b[J";
      }
    } else if (!canPatch || !same) {
      term.reset();
      this.redraws++;
      out = next.join("\r\n");
      this.at = Math.max(0, next.length - 1);
      this.topLine = Math.max(0, next.length - viewRows);
    }
    this.written = next;
    this.screen = vt;
    // Park the Terminal's cursor where the host's is.
    if (next.length && wrap > 0) {
      // Soft wrap: the cursor's row is its line's segment that holds its column.
      const line = Math.min(vt.cursorLine(), lines.length - 1);
      const x = vt.cursor.x;
      const ls = segs[line];
      let k = 0;
      while (k + 1 < ls.length && ls[k + 1][0] <= x) k++;
      const indent = k ? rows[line].hang : 0;
      out += this.moveTo(starts[line] + k, viewRows) + `\x1b[${Math.max(0, x - ls[k][0]) + indent + 1}G`;
    } else if (next.length) {
      const line = Math.min(vt.cursorLine(), next.length - 1);
      if (view.cols >= vt.cols) out += this.moveTo(line, viewRows) + `\x1b[${vt.cursor.x + 1}G`;
      else out += this.parkWrapped(vt, line, view.cols, viewRows);
    }
    if (out) term.write(out);
  }

  /**
   * A Terminal narrower than the host wraps long lines onto more rows, so a
   * host line is not one Terminal row and its column is not the Terminal's.
   * Every update there is a full redraw that leaves the Terminal's cursor at
   * the end of the last line: count the rows back up to the host cursor's
   * line and wrapped row, and the column within that row.
   */
  private parkWrapped(vt: VtScreen, line: number, viewCols: number, viewRows: number): string {
    const lines = vt.lines();
    const vc = Math.max(1, viewCols);
    const rowsOf = (l: Line) => Math.max(1, Math.ceil(lineWidth(l) / vc));
    let start = 0;
    for (let i = 0; i < line; i++) start += rowsOf(lines[i]);
    let total = start;
    for (let i = line; i < lines.length; i++) total += rowsOf(lines[i]);
    const span = rowsOf(lines[line]);
    const x = vt.cursor.x;
    const sub = Math.min(Math.floor(x / vc), span - 1);
    const col = Math.min(x - sub * vc, vc - 1);
    // Rows above the Terminal's screen cannot be reached: stop at its top row.
    const target = Math.max(start + sub, total - viewRows);
    const up = total - 1 - target;
    // The line bookkeeping is meaningless here; the next render redraws anyway.
    this.at = line;
    return (up > 0 ? `\x1b[${up}A` : "") + `\x1b[${col + 1}G`;
  }

  /** Forget what was written: the next render redraws. */
  invalidate(): void {
    this.written = [];
    this.screen = null;
  }

  private newline(viewRows: number): string {
    this.at++;
    if (this.at - this.topLine >= viewRows) this.topLine = this.at - viewRows + 1;
    return "\r\n";
  }

  private moveTo(line: number, viewRows: number): string {
    const target = Math.max(line, this.topLine);
    const delta = target - this.at;
    this.at = target;
    if (this.at - this.topLine >= viewRows) this.topLine = this.at - viewRows + 1;
    if (delta < 0) return `\x1b[${-delta}A`;
    if (delta > 0) return `\x1b[${delta}B`;
    return "";
  }
}

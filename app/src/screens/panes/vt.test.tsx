// VtScreen (the host pane's grid driven by its output) and TerminalRenderer
// (the grid shown in the NSH Terminal as flowing lines).
import { expect, test } from "nsh/test";
import {
  ANSI_TOKENS,
  ansiPalette,
  applySgr,
  BOLD,
  DEFAULT,
  DIM,
  INVERSE,
  lineText,
  hangIndent,
  renderLine,
  softWrapText,
  TerminalRenderer,
  textCells,
  VtScreen,
} from "./vt";
import { boxFontMin, boxFontSize } from "./PaneView";

const rows = (vt: VtScreen) => vt.screen.map(lineText);
const at = (vt: VtScreen, x: number, y: number) => vt.screen[y][x];

test("SGR: colours, 256 / 24-bit, bold, dim, inverse and resets", () => {
  const plain = { fg: DEFAULT, bg: DEFAULT, flags: 0 };
  expect(applySgr(plain, "1;31;42")).toEqual({ fg: 1, bg: 2, flags: BOLD });
  expect(applySgr(plain, "2;7;94;103")).toEqual({ fg: 12, bg: 11, flags: DIM | INVERSE });
  expect(applySgr(plain, "38;5;209").fg).toBe(209);
  expect(applySgr(plain, "38:5:174").fg).toBe(174);
  const rgb = applySgr(plain, "38;2;1;2;3;1");
  expect(rgb.fg).toBe(0x1000000 | 0x010203);
  expect(rgb.flags).toBe(BOLD);
  expect(applySgr(plain, "48:2::10:20:30").bg).toBe(0x1000000 | 0x0a141e);
  expect(applySgr({ fg: 3, bg: 4, flags: BOLD | DIM | INVERSE }, "22;27;39;49")).toEqual(plain);
  expect(applySgr({ fg: 3, bg: 4, flags: BOLD }, "")).toEqual(plain);
});

test("text, CR/LF, wrap at the host width and wide characters", () => {
  const vt = new VtScreen(10, 3);
  vt.write("hello\r\nworld");
  expect(rows(vt)).toEqual(["hello", "world", ""]);
  expect(vt.cursor).toEqual({ x: 5, y: 1 });
  vt.write("\r\n0123456789ab");
  // 10 columns: "ab" wraps onto a new line and "hello" scrolls into history.
  expect(rows(vt)).toEqual(["world", "0123456789", "ab"]);
  expect(vt.history.map(lineText)).toEqual(["hello"]);
  const w = new VtScreen(6, 2);
  w.write("a日b");
  expect(lineText(w.screen[0])).toBe("a日b");
  expect(w.cursor.x).toBe(4);
});

test("cursor moves, erase line / display, insert / delete", () => {
  const vt = new VtScreen(10, 4);
  vt.write("aaaa\r\nbbbb\r\ncccc");
  vt.write("\x1b[2;3HX"); // row 2 col 3
  expect(rows(vt)[1]).toBe("bbXb");
  vt.write("\x1b[A\x1b[2DY"); // up 1, left 2
  expect(rows(vt)[0]).toBe("aYaa");
  vt.write("\x1b[3;2H\x1b[K"); // erase to end of line
  expect(rows(vt)[2]).toBe("c");
  vt.write("\x1b[1;1H\x1b[2P"); // delete 2 chars
  expect(rows(vt)[0]).toBe("aa");
  vt.write("\x1b[2@"); // insert 2 blanks
  expect(rows(vt)[0]).toBe("  aa");
  vt.write("\x1b[2;1H\x1b[L"); // insert a line at row 2
  expect(rows(vt)).toEqual(["  aa", "", "bbXb", "c"]);
  vt.write("\x1b[M"); // delete it again
  expect(rows(vt)).toEqual(["  aa", "bbXb", "c", ""]);
  vt.write("\x1b[2;3H\x1b[J"); // erase below (from the cursor)
  expect(rows(vt)).toEqual(["  aa", "bb", "", ""]);
  vt.write("\x1b[2J");
  expect(rows(vt)).toEqual(["", "", "", ""]);
  expect(vt.history.length).toBe(0);
});

test("styles land in cells and render back as SGR", () => {
  const vt = new VtScreen(20, 2);
  vt.write("\x1b[1;32mok\x1b[0m plain \x1b[7;38;5;209mX\x1b[m");
  expect(at(vt, 0, 0)).toEqual({ ch: "o", fg: 2, bg: DEFAULT, flags: BOLD });
  expect(at(vt, 3, 0).fg).toBe(DEFAULT);
  expect(at(vt, 9, 0)).toEqual({ ch: "X", fg: 209, bg: DEFAULT, flags: INVERSE });
  expect(renderLine(vt.screen[0])).toBe("\x1b[0;1;32mok\x1b[0m plain \x1b[0;7;38;5;209mX\x1b[0m");
  // A chunk may end in the middle of a sequence.
  const s = new VtScreen(10, 1);
  s.write("\x1b[3");
  s.write("1mR");
  expect(at(s, 0, 0).fg).toBe(1);
});

test("alternate screen keeps the main screen and its history", () => {
  const vt = new VtScreen(10, 2);
  vt.write("one\r\ntwo\r\nthree");
  expect(vt.plainText()).toBe("one\ntwo\nthree");
  vt.write("\x1b[?1049h\x1b[Hvim");
  expect(vt.alternate).toBe(true);
  expect(vt.plainText()).toBe("vim");
  vt.write("\r\n\r\n\r\nmore"); // scrolling the alternate screen keeps no history
  expect(vt.history.map(lineText)).toEqual(["one"]);
  vt.write("\x1b[?1049l");
  expect(vt.alternate).toBe(false);
  expect(vt.plainText()).toBe("one\ntwo\nthree");
  expect(vt.cursor).toEqual({ x: 5, y: 1 });
});

test("scroll region, reverse index, cursor save / restore, OSC title", () => {
  const vt = new VtScreen(5, 4);
  vt.write("a\r\nb\r\nc\r\nd");
  vt.write("\x1b[2;3r"); // rows 2..3
  vt.write("\x1b[3;1H\nX");
  expect(rows(vt)).toEqual(["a", "c", "X", "d"]);
  vt.write("\x1b[2;1H\x1bMY");
  expect(rows(vt)).toEqual(["a", "Y", "c", "d"]);
  vt.write("\x1b[r\x1b7\x1b[4;4HZ\x1b8W");
  expect(rows(vt)[0]).toBe("W");
  vt.write("\x1b]0;my title\x07");
  expect(vt.title).toBe("my title");
});

test("snapshot, resize, older history", () => {
  const vt = new VtScreen();
  vt.loadSnapshot({
    cols: 12,
    rows: 3,
    scrollback: "\x1b[31mold 1\x1b[0m\nold 2",
    screen: "line A\n\x1b[1mline B\x1b[0m\n$ ",
    cursor: { x: 2, y: 2, visible: true },
  });
  expect(vt.cols).toBe(12);
  expect(vt.plainText()).toBe("old 1\nold 2\nline A\nline B\n$");
  expect(vt.history[0][0].fg).toBe(1);
  expect(vt.cursor).toEqual({ x: 2, y: 2 });
  vt.write("ls\r\nfile\r\n$ ");
  expect(vt.plainText()).toBe("old 1\nold 2\nline A\nline B\n$ ls\nfile\n$");
  vt.prependHistory(["older"]);
  expect(vt.plainText().split("\n")[0]).toBe("older");
  vt.resize(8, 2);
  expect(vt.rows).toBe(2);
  expect(rows(vt)).toEqual(["file", "$"]);
  expect(vt.cursor.y).toBe(1);
});

test("ANSI colours map to theme tokens", () => {
  expect(ANSI_TOKENS.dark.length).toBe(16);
  expect(ANSI_TOKENS.light.length).toBe(16);
  // Normal red / green (diff - / +) are the v3 tones, saturated enough to read on the surface.
  expect(ANSI_TOKENS.dark[1]).toBe("tone-red");
  expect(ANSI_TOKENS.dark[2]).toBe("tone-green");
  expect(ANSI_TOKENS.dark[4]).toBe("tone-blue");
  expect(ANSI_TOKENS.dark[10]).toBe("ok");
  const pal = ansiPalette("dark", (n) => `#${n}`);
  expect(pal.foreground).toBe("#foreground");
  expect(pal.background).toBe("#background");
  expect(pal.ansi[3]).toBe("#tone-amber");
});

/** A fake Terminal: applies what the renderer writes to a VtScreen of the Terminal's size. */
function fakeTerm(cols: number, rowsN: number) {
  const out = { screen: new VtScreen(cols, rowsN), writes: [] as string[], resets: 0 };
  return {
    out,
    term: {
      write: (d: string) => {
        out.writes.push(d);
        out.screen.write(d);
      },
      reset: () => {
        out.resets++;
        out.screen = new VtScreen(cols, rowsN);
      },
    },
  };
}
const shown = (s: VtScreen) => s.plainText();

test("renderer: full draw, then in-place updates near the end", () => {
  const host = new VtScreen(20, 5);
  host.write("one\r\ntwo\r\n$ ");
  const { term, out } = fakeTerm(30, 10);
  const r = new TerminalRenderer();
  r.render(term, host, { cols: 30, rows: 10 });
  expect(out.resets).toBe(1);
  expect(shown(out.screen)).toBe("one\ntwo\n$");
  host.write("ls\r\nfile\r\n$ ");
  r.render(term, host, { cols: 30, rows: 10 });
  expect(out.resets).toBe(1);
  expect(shown(out.screen)).toBe("one\ntwo\n$ ls\nfile\n$");
  // A spinner line rewritten in place (cursor up, erase line).
  host.write("\x1b[1A\r\x1b[Kfile2\x1b[1B\r");
  r.render(term, host, { cols: 30, rows: 10 });
  expect(out.resets).toBe(1);
  expect(shown(out.screen)).toBe("one\ntwo\n$ ls\nfile2\n$");
  // Clear the screen: lines removed at the end.
  host.write("\x1b[2J\x1b[H");
  r.render(term, host, { cols: 30, rows: 10 });
  expect(shown(out.screen)).toBe(shown(host));
  // The host cursor is where the Terminal's is.
  host.write("abc");
  r.render(term, host, { cols: 30, rows: 10 });
  expect(out.screen.cursor.x).toBe(host.cursor.x);
});

test("renderer: a change above the Terminal's screen, or a narrower Terminal, redraws", () => {
  const host = new VtScreen(10, 20);
  for (let i = 0; i < 15; i++) host.write(`l${i}\r\n`);
  const { term, out } = fakeTerm(12, 4);
  const r = new TerminalRenderer();
  r.render(term, host, { cols: 12, rows: 4 });
  host.write("\x1b[1;1HX"); // the first line: long off the Terminal's 4 rows
  r.render(term, host, { cols: 12, rows: 4 });
  expect(out.resets).toBe(2);
  expect(shown(out.screen).split("\n").slice(-3)).toEqual(shown(host).split("\n").slice(-3));
  // Narrower than the host: every update redraws.
  r.render(term, host, { cols: 8, rows: 4 }, true);
  host.write("\x1b[16;1Hend");
  r.render(term, host, { cols: 8, rows: 4 });
  expect(out.resets).toBe(4);
});

test("renderer: the cursor lands after a (y/n) prompt, not inside it", () => {
  // A snapshot whose cursor sits after the prompt line's last character.
  const host = new VtScreen(40, 4);
  const prompt = "Allow Bash(rm -rf target/)? (y/n)";
  host.loadSnapshot({ cols: 40, rows: 4, cursor: { x: prompt.length, y: 1 }, scrollback: "one\ntwo", screen: `three\n${prompt}` });
  const { term, out } = fakeTerm(50, 10);
  const r = new TerminalRenderer();
  r.render(term, host, { cols: 50, rows: 10 });
  expect(shown(out.screen).split("\n").at(-1)).toBe(prompt);
  expect(out.screen.cursor).toEqual({ x: prompt.length, y: 3 });
});

test("renderer: on a narrower Terminal the cursor follows the wrapped rows", () => {
  // Host 30 wide; the Terminal (wrap on) is 10 wide, so a 25-cell line takes 3 rows.
  const host = new VtScreen(30, 5);
  host.write("short\r\n" + "x".repeat(25) + "\r\nlast line\x1b[2;13H");
  expect(host.cursor).toEqual({ x: 12, y: 1 });
  const { term, out } = fakeTerm(10, 20);
  const r = new TerminalRenderer();
  r.render(term, host, { cols: 10, rows: 20 }, true);
  // Rows: "short" (0), the long line (1-3), "last line" (4): x 12 is row 2, column 2.
  expect(out.screen.cursor).toEqual({ x: 2, y: 2 });
  // The cursor's line scrolled above a 3-row Terminal: it stops on the top row.
  const small = fakeTerm(10, 3);
  new TerminalRenderer().render(small.term, host, { cols: 10, rows: 3 }, true);
  expect(small.out.screen.cursor.y).toBe(0);
  expect(small.out.screen.cursor.x).toBe(2);
});

test("soft wrap: continuation rows hang under the text after the gutter", () => {
  // A diff line: under the code, not under the number and ±.
  const diff = `  22 +   ${"word ".repeat(12).trim()}`;
  const rows = softWrapText(diff, 30).split("\n");
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.every((r) => r.length <= 30)).toBe(true);
  for (const r of rows.slice(1)) expect(r.startsWith(" ".repeat(9)) && r[9] !== " ").toBe(true);
  // A vitest gutter `  48|  code`, a tool result `  ⎿  text`, a bullet `⏺ text`, leading blanks.
  expect(hangIndent(textCells("     48|     expect(x)"), 22, 40)).toBe(13);
  expect(hangIndent(textCells("  ⎿  Updated src/a.ts"), 20, 40)).toBe(5);
  expect(hangIndent(textCells("⏺ The API returns 401"), 21, 40)).toBe(2);
  expect(hangIndent(textCells("    indented prose"), 18, 40)).toBe(4);
  expect(hangIndent(textCells("plain prose"), 11, 40)).toBe(0);
  // Never more than half the width, and never the whole line.
  expect(hangIndent(textCells(`${" ".repeat(30)}x y`), 33, 20)).toBe(10);
  expect(hangIndent(textCells("    "), 4, 20)).toBe(0);
  // Without a gutter the rows are as before.
  expect(softWrapText("x".repeat(45), 20).split("\n").map((r) => r.length)).toEqual([20, 20, 5]);
});

test("soft wrap renderer: hanging rows and the cursor on a continuation row", () => {
  const vt = new VtScreen(60, 4, 100);
  vt.write("  ⎿  aaaa bbbb cccc dddd eeee ffff");
  const out: string[] = [];
  const sink = { write: (d: string) => out.push(d), reset: () => {} };
  const r = new TerminalRenderer();
  r.render(sink, vt, { cols: 20, rows: 10 }, false, 15);
  const all = out.join("");
  expect(all).toContain("  ⎿  aaaa bbbb\r\n     cccc dddd\r\n     eeee ffff");
  // The cursor (after "ffff") lands after the indent on the last row: 5 + 9 + 1.
  expect(all.endsWith("\x1b[15G")).toBe(true);
});

test("soft wrap: a box block wider than the pane gets a smaller font, down to 70 %", () => {
  expect(boxFontMin(13)).toBe(9);
  expect(boxFontMin(12)).toBe(8.5);
  // A 68-column permission box in a 500 pt pane at 13 pt shrinks to fit.
  const f = boxFontSize(500, 68, 13);
  expect(f).toBeLessThan(13);
  expect(f).toBeGreaterThanOrEqual(9);
  expect((68 + 2) * 0.6 * 1.02 * f).toBeLessThanOrEqual(500);
  // It fits already: unchanged. A 120-column box on a phone would need < 70 %: scrolls at the size.
  expect(boxFontSize(1200, 68, 13)).toBe(13);
  expect(boxFontSize(366, 120, 12)).toBe(12);
});

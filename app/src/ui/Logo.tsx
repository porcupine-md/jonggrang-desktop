// The jonggrang brand mark: the pixel-art candi (temple) holding a </> mark, traced from the
// user's logo (design/refs/logo-source.jpeg). The same grid drives app/assets/icon.svg.
import { Canvas, colorScheme, token } from "nsh";
import type { Tokens } from "nsh";

/** The temple, one string per pixel row: `#` body, `o` highlight (drawn in the same colour here). */
export const TEMPLE_GRID = [
  ".............o.............",
  ".............#.............",
  ".............#.............",
  "............o#o............",
  "............###............",
  "...........o...o...........",
  "...........#####...........",
  "...........#...#...........",
  ".........#.#.#.#.#.........",
  ".........##..#..##.........",
  "........#....#....#........",
  "........###.#.#.###........",
  "........#...#.#...#........",
  ".......#...#...#...#.......",
  ".......###.#...#.###.......",
  ".......#...........#.......",
  "......#.............#......",
  "......#.............#......",
  ".....#.#...........#.#.....",
  ".....o...............o.....",
  ".....#...............#.....",
  "....####.#########.####....",
  "....#.................#....",
  ".....###.#########.###.....",
  ".....#..#....#....#..#.....",
  ".....#..#...#.#...#..#.....",
  ".....#..#..#...#..#..#.....",
  ".....#####.#####.#####.....",
  ".....#..#..#...#..#..#.....",
  ".....#..#..#...#..#..#.....",
  "..#.######.#...#.######.#..",
  "..#.#......#...#......#.#..",
  ".########.#.....#.########.",
  ".#........#.###.#........#.",
  "#........#.......#........#",
  "##########.#####.##########",
] as const;

/**
 * The </> mark inside the temple, in grid units: [x, y, width, height]. The source draws it on a
 * finer pixel (3/4 of a temple cell, ~19.5px against 25.6px in logo-source.jpeg), so the squares
 * are 0.75 units on a quarter-unit grid: two chevrons of five squares and a slash of three
 * steps. app/assets/icon.svg holds the same rects (16pt cells, origin 296,224).
 */
export const CODE_MARK: readonly (readonly [number, number, number, number])[] = [
  // <
  [10.5, 16, 0.75, 0.75],
  [9.75, 16.75, 0.75, 0.75],
  [9, 17.5, 0.75, 0.75],
  [9.75, 18.25, 0.75, 0.75],
  [10.5, 19, 0.75, 0.75],
  // /
  [13.75, 15.5, 0.75, 1.5],
  [13, 17, 0.75, 1.75],
  [12.25, 18.75, 0.75, 1.5],
  // >
  [15.5, 16, 0.75, 0.75],
  [16.25, 16.75, 0.75, 0.75],
  [17, 17.5, 0.75, 0.75],
  [16.25, 18.25, 0.75, 0.75],
  [15.5, 19, 0.75, 0.75],
];

/** Below this height (points) the mark's squares are under ~1.3pt and blur; it is left out. */
export const CODE_MARK_MIN_SIZE = 64;

const COLS = TEMPLE_GRID[0].length;
const ROWS = TEMPLE_GRID.length;

/** Horizontal runs of lit pixels: [x, y, width] in grid cells. */
const RUNS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  TEMPLE_GRID.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] === ".") {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x] !== ".") x++;
      out.push([start, y, x - start]);
    }
  });
  return out;
})();

export interface LogoProps {
  /** Height in points (default 20); the width follows the temple's 27:36 aspect. */
  size?: number;
  /** Fill colour as a token name (default `tone-amber`). */
  color?: keyof Tokens;
  testID?: string;
  /** Accessible name; leave out when a "jonggrang" label sits beside it. */
  label?: string;
}

/**
 * The temple mark, monochrome, drawn on a Canvas (crisp at any scale, themed colour). The </>
 * inside is drawn only from CODE_MARK_MIN_SIZE up; small sizes show the bare temple.
 */
export function Logo(props: LogoProps) {
  const height = () => props.size ?? 20;
  const width = () => Math.round((height() * COLS) / ROWS);
  return (
    <Canvas
      testID={props.testID}
      accessibilityLabel={props.label}
      style={{ width: width(), height: height() }}
      draw={(cx, box) => {
        colorScheme(); // redraw when the appearance (and so the token) changes
        const s = Math.min(box.width / COLS, box.height / ROWS);
        cx.translate((box.width - COLS * s) / 2, (box.height - ROWS * s) / 2);
        cx.scale(s, s);
        cx.fillStyle = String(token(props.color ?? "tone-amber"));
        for (const [x, y, w] of RUNS) cx.fillRect(x, y, w, 1);
        if (height() >= CODE_MARK_MIN_SIZE) for (const [x, y, w, h] of CODE_MARK) cx.fillRect(x, y, w, h);
      }}
    />
  );
}

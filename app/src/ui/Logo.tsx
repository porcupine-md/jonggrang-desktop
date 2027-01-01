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
  "......#...#...#.#...#......",
  "......#..#...#...#..#......",
  ".....#.#..#..#..#..#.#.....",
  ".....o......#........o.....",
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

/** The temple mark, monochrome, drawn on a Canvas (crisp at any scale, themed colour). */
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
      }}
    />
  );
}

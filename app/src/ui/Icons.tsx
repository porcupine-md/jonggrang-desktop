// Line icons drawn as vector paths on a Canvas (no glyph fonts): the v3 mockups'
// tray, kanban, file, magnifier, sidebar … icons. Path data is from Lucide
// (https://lucide.dev, ISC licence, © Lucide contributors), 24×24 viewBox,
// stroked with round caps and joins; `Path2D` parses SVG path data natively.
import { Canvas, colorScheme, Path2D, token } from "nsh";
import type { Tokens } from "nsh";
import { type V3Tone } from "./tokens";

/** SVG path data per icon, in a 24×24 box. */
export const ICON_PATHS = {
  tray: ["M22 12h-6l-2 3h-4l-2-3H2", "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"],
  kanban: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M8 7v7", "M12 7v4", "M16 7v9"],
  file: ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z", "M14 2v4a2 2 0 0 0 2 2h4"],
  search: ["M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0z", "m21 21-4.3-4.3"],
  sidebar: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M9 3v18"],
  inspector: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M15 3v18"],
  split: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M12 3v18"],
  zoom: ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"],
  more: ["M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z", "M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z", "M20 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  plus: ["M5 12h14", "M12 5v14"],
  chevron: ["m9 18 6-6-6-6"],
  "chevron-down": ["m6 9 6 6 6-6"],
  back: ["m15 18-6-6 6-6"],
  keyboard: [
    "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
    "M6 8h.01",
    "M10 8h.01",
    "M14 8h.01",
    "M18 8h.01",
    "M8 12h.01",
    "M12 12h.01",
    "M16 12h.01",
    "M7 16h10",
  ],
  pencil: [
    "M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z",
    "m15 5 4 4",
  ],
  send: [
    "M14.54 21.69a.5.5 0 0 0 .94-.02l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.02.94l7.93 3.18a2 2 0 0 1 1.11 1.11z",
    "m21.85 2.15-10.94 10.94",
  ],
  gear: [
    "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
  grid: [
    "M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z",
    "M4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z",
  ],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  close: ["M18 6 6 18", "m6 6 12 12"],
  terminal: ["m4 17 6-6-6-6", "M12 19h8"],
  home: ["M3 10.5 12 3l9 7.5", "M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9", "M10 21v-6h4v6"],
  folder: ["M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICON_PATHS;

export const ICON_NAMES = Object.keys(ICON_PATHS) as IconName[];

export const isIconName = (s: string): s is IconName => Object.prototype.hasOwnProperty.call(ICON_PATHS, s);

/** The Unicode stand-ins older call sites pass as `icon=` → the drawn icon that replaces them. */
export const GLYPH_ICONS: Record<string, IconName> = {
  "▭": "tray",
  "▦": "kanban",
  "▤": "file",
  "⌕": "search",
  "◧": "sidebar",
  "◫": "split",
  "◨": "inspector",
  "⋯": "more",
  "…": "more",
  "+": "plus",
  "＋": "plus",
  "›": "chevron",
  "‹": "back",
  "⚙": "gear",
  "☰": "menu",
  "⤢": "zoom",
  "⌨": "keyboard",
  "✎": "pencil",
  "✕": "close",
  "×": "close",
  "⌂": "home",
};

/** An icon name, or the drawn icon a Unicode stand-in maps to; null for a glyph that stays text. */
export function iconFor(nameOrGlyph: string): IconName | null {
  if (isIconName(nameOrGlyph)) return nameOrGlyph;
  return GLYPH_ICONS[nameOrGlyph] ?? null;
}

/** v3 tones → the token the stroke is drawn in. */
const TONE_TOKEN: Record<V3Tone, keyof Tokens> = {
  strong: "strong",
  text: "foreground",
  muted: "muted-foreground",
  faint: "faint",
  blue: "tone-blue",
  amber: "tone-amber",
  red: "tone-red",
  green: "tone-green",
  teal: "tone-teal",
  on: "on-tone",
};

const PATH_CACHE = new Map<IconName, Path2D[]>();
function paths(name: IconName): Path2D[] {
  let p = PATH_CACHE.get(name);
  if (!p) {
    p = ICON_PATHS[name].map((d) => new Path2D(d));
    PATH_CACHE.set(name, p);
  }
  return p;
}

export interface IconProps {
  name: IconName;
  /** Box size in points (default 16). */
  size?: number;
  /** Stroke colour as a v3 tone (default muted); `color` (a token name) wins. */
  tone?: V3Tone;
  color?: keyof Tokens;
  /** Stroke width in the 24-unit box (default 1.75: ~1.2pt at 16). */
  strokeWidth?: number;
  testID?: string;
  /** Accessible name; icons beside a label leave it out (decorative). */
  label?: string;
}

/** A drawn line icon (vector paths on a Canvas, themed stroke, crisp at any scale). */
export function Icon(props: IconProps) {
  const size = () => props.size ?? 16;
  return (
    <Canvas
      testID={props.testID}
      accessibilityLabel={props.label}
      style={{ width: size(), height: size() }}
      draw={(cx, box) => {
        colorScheme(); // redraw when the appearance (and so the token) changes
        const s = Math.min(box.width, box.height) / 24;
        cx.scale(s, s);
        cx.strokeStyle = String(token(props.color ?? TONE_TOKEN[props.tone ?? "muted"]));
        cx.lineWidth = props.strokeWidth ?? 1.75;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        for (const p of paths(props.name)) cx.stroke(p);
      }}
    />
  );
}

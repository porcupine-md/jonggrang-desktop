// The pane's own content in a Terminal widget (never candi's chrome).
//
// Renderer seam: a `PaneSource` turns whatever the host gives into bytes for
// the terminal. On a 0.48 host the pane stream feeds a VtScreen and its
// TerminalRenderer (stream.ts, vt.ts); on an older host `plainTextSource`
// writes the polled pane_read text (append when it only grew, else redraw).
// With the stream, `cols` is the host pane's width and `revision` says when
// the screen changed.
//
// Desktop, no wrap: pane_read lines are as wide as the host's terminal (120+
// columns), and the Terminal sizes its grid to its own width, so a narrow pane
// would wrap them and break box drawing. The Terminal is therefore as wide as
// the widest line (plus slack) inside a horizontal Scroll; the ⋯ menu's text
// size and Fit, or a pinch, change the font size instead. It follows the end,
// so the prompt stays in view. `allowWrap` lets the Terminal itself wrap at
// the pane's width (lines continue at column 0; no longer used by the screens).
//
// Soft wrap (`softWrap`: the phone, and desktop panes unless ⋯ Wrap is off):
// the source breaks plain lines at the visible width (vt.ts wrapRows), with
// continuation rows indented under the text after the line's gutter, but rows
// drawn with box characters stay whole. A box block wider than the pane is
// drawn at a smaller font so it fits (boxFontSize, down to 70 %); one that
// would need less keeps the size, and the Terminal is as wide as the widest
// box row and scrolls sideways as one block while the prose reads without
// scrolling.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Terminal, type TerminalPalette, type TerminalRef } from "nsh/base";
import { TEXT_SIZE } from "../../ui";
import { TERMINAL_FONT } from "./fonts";
import { charCells, softWrapText, unwrappedCols } from "./vt";

/** Feeds a terminal from the host's pane content. */
export interface PaneSource {
  /** Called whenever the polled text changes; writes to the terminal what changed. `force` redraws all of it (the grid was resized). `wrap` > 0: soft-wrap to that many columns (a change redraws). */
  update(term: Pick<TerminalRef, "write" | "reset">, text: string, force?: boolean, view?: { cols: number; rows: number }, wrap?: number): void;
}

/** A plain-text source: newline → CRLF, append when the text only grew, else redraw. */
export function plainTextSource(): PaneSource {
  let shown = "";
  let shownWrap = 0;
  return {
    update(term, raw, force, _view, wrap = 0) {
      if (wrap !== shownWrap) force = true;
      shownWrap = wrap;
      const text = softWrapText(raw, wrap);
      if (text === shown && !force) return;
      const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");
      if (!force && shown && text.startsWith(shown)) term.write(crlf(text.slice(shown.length)));
      else {
        term.reset();
        term.write(crlf(text));
      }
      shown = text;
    },
  };
}

/** JetBrains Mono's advance: 600 of 1000 units per em. */
export const CELL_EM = 0.6;
export const FONT_MIN = 5;
export const FONT_MAX = 24;
/** The grid is never narrower than this many columns. */
const MIN_COLS = 20;
/** Spare columns past the widest line, so rounding never wraps it. */
export const SLACK_COLS = 2;
/** Row height per point of font size (the Terminal's 18 pt rows at 12 pt). */
const LINE_EM = 1.5;
/** A text engine may round a cell a little wider than 0.6 em: 2 % more room. */
const CELL_SLACK = 1.02;

/** Terminal columns a line takes. */
export function lineCols(line: string): number {
  let n = 0;
  for (const ch of line.replace(/\s+$/, "")) n += charCells(ch.codePointAt(0)!);
  return n;
}

/** Columns of the widest line. */
export function contentCols(text: string): number {
  return text.split("\n").reduce((m, l) => Math.max(m, lineCols(l)), 0);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The font size (half-point steps) that fits `cols` (plus slack) in `width` points, never above `base`. */
export function fitFontSize(width: number, cols: number, base: number): number {
  return clamp(Math.floor((width / ((cols + SLACK_COLS) * CELL_EM * CELL_SLACK)) * 2) / 2, FONT_MIN, base);
}

/** The smallest font a box block is shrunk to (soft wrap): 70 % of the chosen size, in half points. */
export function boxFontMin(size: number): number {
  return Math.max(FONT_MIN, Math.round(size * 0.7 * 2) / 2);
}

/**
 * Soft wrap: the font size that fits a box block of `cols` columns in `width`
 * points. `size` when it fits already, or when it would need less than
 * boxFontMin (then the block scrolls sideways at `size`).
 */
export function boxFontSize(width: number, cols: number, size: number): number {
  const fit = fitFontSize(width, cols, size);
  return fit >= size || fit < boxFontMin(size) ? size : fit;
}

/** Display choices shared by every pane view, kept while switching panes. */
export const paneDisplay = {
  /** Desktop: soft-wrap lines wider than the pane (on by default; off scrolls sideways). */
  wrap: signal(true),
  /** Shrink the font so the widest line fits the pane. */
  fit: signal(false),
  /** Points added to the base font size (A−/A+, pinch). */
  step: signal(0),
};

export interface PaneViewProps {
  /** The pane's current text (from `store.paneText()`). */
  text: string;
  /** Terminal input (keys and typed text); omit for a read-only view. */
  onData?: (data: string) => void;
  fontSize?: number;
  source?: PaneSource;
  label?: string;
  testID?: string;
  /** Offer the wrap toggle (desktop). Without it (and softWrap) lines never wrap. */
  allowWrap?: boolean;
  /** Phone: break plain lines at the visible width; box rows stay whole and scroll sideways. */
  softWrap?: boolean;
  /** The host pane's columns (pane stream): the grid is this wide, not the widest line. */
  cols?: number;
  /** Changes whenever the source has something new to draw (pane stream). */
  revision?: number;
  /** Terminal colours (ANSI colours as theme tokens). */
  palette?: TerminalPalette;
  /** Where the content comes from (stream / poll), for tests. */
  feedMode?: string;
  /** Receives the view's font size and mode, for display controls drawn elsewhere (the ⋯ menu). */
  tools?: PaneTools;
  /** Receives the Terminal's handle (focus for the phone's keyboard button). */
  onTerminal?: (ref: TerminalRef) => void;
  /** Focus mode: the Terminal takes the keyboard focus (and gets it back when set again). */
  active?: boolean;
  /** The grid the room holds at the current font size, whenever it changes (a shell the app
   * opened is resized to it: pane_resize, 0.53). */
  onFit?: (cols: number, rows: number) => void;
}

/** What the display controls need from one PaneView: its font size and mode. */
interface PaneToolsState {
  fontSize: number;
  base: number;
  fitting: boolean;
  wrapping: boolean;
}

/**
 * The display controls' handle on a PaneView. The controls live in a ⋯ menu
 * (desktop pane header, phone title menu), never over the terminal's text.
 */
export function createPaneTools() {
  // The PaneView attaches a getter once (not an effect pushing copies, which wrote a signal inside
  // an effect on every change): state() follows the view's own computeds.
  const source = signal<{ get: () => PaneToolsState } | null>(null);
  const idle: PaneToolsState = { fontSize: 13, base: 13, fitting: false, wrapping: false };
  const state = computed(() => source()?.get() ?? idle);
  const setSize = (size: number) => {
    paneDisplay.fit.set(false);
    paneDisplay.step.set(Math.round(clamp(size, FONT_MIN, FONT_MAX)) - state().base);
  };
  return {
    state,
    /** PaneView only: where state() reads from. */
    attach: (get: () => PaneToolsState) => untracked(() => source.set({ get })),
    fontSize: () => state().fontSize,
    fitting: () => state().fitting,
    wrapping: () => state().wrapping,
    setSize,
    canShrink: () => state().fitting || state().fontSize > FONT_MIN,
    canGrow: () => state().fitting || state().fontSize < FONT_MAX,
    smaller: () => setSize(state().fontSize - 1),
    larger: () => setSize(state().fontSize + 1),
    toggleFit: () => paneDisplay.fit.set(!paneDisplay.fit()),
    toggleWrap: () => paneDisplay.wrap.set(!paneDisplay.wrap()),
  };
}
export type PaneTools = ReturnType<typeof createPaneTools>;

export function PaneView(props: PaneViewProps) {
  const source = props.source ?? plainTextSource();
  const id = props.testID ?? "pane-view";
  const term = signal<TerminalRef | null>(null);
  /** The room the terminal has (inside the padding). */
  const room = signal({ w: 0, h: 0 });
  /** The grid the terminal reports. */
  const grid = signal({ cols: 0, rows: 0 });

  // Widest line seen, never shrinking: a narrower grid would re-wrap and redraw.
  let widest = MIN_COLS;
  const cols = computed(() =>
    // Soft wrap: only box rows are drawn unwrapped, so only they set the grid's width.
    props.softWrap
      ? (widest = Math.max(widest, unwrappedCols(props.text)))
      : props.cols
        ? Math.max(MIN_COLS, props.cols)
        : (widest = Math.max(widest, contentCols(props.text))),
  );
  const view = () => untracked(() => grid());
  const base = () => props.fontSize ?? 13;
  const wrapping = () => !!props.allowWrap && paneDisplay.wrap();
  const fitting = () => paneDisplay.fit() && !wrapping() && room().w > 0;
  const fontSize = computed(() => {
    if (fitting()) return fitFontSize(room().w, cols(), base());
    const size = clamp(base() + paneDisplay.step(), FONT_MIN, FONT_MAX);
    // Soft wrap: a box block (a permission box) wider than the pane is drawn smaller so it fits,
    // down to boxFontMin; a box that would need less than that keeps the size and scrolls.
    return props.softWrap && !wrapping() && room().w > 0 ? boxFontSize(room().w, cols(), size) : size;
  });
  /** Soft wrap: the columns the room shows at this font size (the Terminal may be wider, for box rows). */
  const wrapCols = computed(() =>
    props.softWrap && !wrapping() && room().w > 0 ? Math.max(MIN_COLS, Math.floor(room().w / (CELL_EM * CELL_SLACK * fontSize()))) : 0,
  );
  const width = computed(() =>
    wrapping() ? room().w : Math.max(room().w, Math.ceil((cols() + SLACK_COLS) * CELL_EM * CELL_SLACK * fontSize())),
  );

  // The room's grid at this font size, for a host pane that follows the view (onFit). The
  // callback only schedules work (no signal write inside the effect).
  effect(() => {
    const r = room();
    const size = fontSize();
    if (!props.onFit || r.w <= 0 || r.h <= 0) return;
    const cols = Math.floor(r.w / (CELL_EM * CELL_SLACK * size));
    const rows = Math.floor(r.h / Math.round(size * LINE_EM));
    untracked(() => props.onFit!(cols, rows));
  });

  props.tools?.attach(() => ({ fontSize: fontSize(), base: base(), fitting: fitting(), wrapping: wrapping() }));

  effect(() => {
    const t = term();
    if (t && props.active && props.onData) t.focus();
  });

  effect(() => {
    const t = term();
    const text = props.text;
    void props.revision;
    const wrap = wrapCols();
    if (t) source.update(t, text, false, view(), wrap);
  });

  const setSize = (size: number) => {
    paneDisplay.fit.set(false);
    paneDisplay.step.set(Math.round(clamp(size, FONT_MIN, FONT_MAX)) - base());
  };
  let pinch = 1;

  return (
    <View
      testID={id}
      class="flex-1 overflow-hidden bg-surface px-3 py-1"
      onPinchEnd={(e) => setSize(fontSize() * e.scale)}
      onPinch={(e) => {
        if (e.phase === "start") pinch = 1;
        pinch *= 1 + e.delta;
        if (e.phase === "end") setSize(fontSize() * pinch);
      }}
    >
      {/* The Scroll is absolute so the Terminal's height never props this box open:
          when a banner or prompt line appears around it, the box shrinks and the
          terminal follows, instead of keeping its old height under the card. */}
      <View testID={`${id}-room`} class="flex-1 overflow-hidden" onLayout={(e) => room.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
        <Scroll testID={`${id}-scroll`} horizontal zoomable={false} scrollable={!wrapping()} class="absolute inset-0">
          <Terminal
            testID={`${id}-terminal`}
            ref={(r: TerminalRef) => {
              term.set(r);
              props.onTerminal?.(r);
            }}
            style={{ width: width(), height: room().h }}
            fontFamily={TERMINAL_FONT}
            palette={props.palette}
            scrollback={5000}
            fontSize={fontSize()}
            lineHeight={Math.round(fontSize() * LINE_EM)}
            cursorBlink={!!props.active}
            readOnly={!props.onData}
            accessibilityLabel={props.label ?? "Pane"}
            onData={props.onData ? (e) => props.onData!(e.data) : undefined}
            onResize={(e) => {
              grid.set({ cols: e.cols, rows: e.rows });
              // The emulator wrapped what it had at the old size: draw it again.
              const t = term();
              if (t) source.update(t, props.text, true, { cols: e.cols, rows: e.rows }, untracked(() => wrapCols()));
            }}
          />
        </Scroll>
      </View>

      {/* The last line for screen readers and tests (the Terminal's cells are not text views). */}
      <Text testID={`${id}-last`} class={`absolute bottom-0 left-0 opacity-0 ${TEXT_SIZE.xs} text-muted-foreground`}>
        {props.text.replace(/\s+$/, "").split("\n").pop() ?? ""}
      </Text>
      <Text testID={`${id}-feed`} class={`absolute bottom-0 left-0 opacity-0 ${TEXT_SIZE.xs} text-muted-foreground`} accessibilityElementsHidden>
        {props.feedMode ?? "poll"}
      </Text>
      {/* The grid as the terminal reports it, and the display mode (tests). */}
      <Text testID={`${id}-grid`} class={`absolute bottom-0 left-0 opacity-0 ${TEXT_SIZE.xs} text-muted-foreground`} accessibilityElementsHidden>
        {`${grid().cols}x${grid().rows} ${fontSize()}pt ${wrapping() ? "wrap" : fitting() ? "fit" : wrapCols() ? "soft" : "scroll"} need ${cols()}`}
      </Text>
      <Text testID={`${id}-softwrap`} class={`absolute bottom-0 left-0 opacity-0 ${TEXT_SIZE.xs} text-muted-foreground`} accessibilityElementsHidden>
        {String(wrapCols())}
      </Text>
    </View>
  );
}

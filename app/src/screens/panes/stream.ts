// One pane's content feed: the live pane stream (0.48) into a VtScreen, or
// pane_read polling on an older host. The controller makes one per view and
// points it at the pane it shows; PaneView draws it through `source`.
import { colorScheme, signal, token } from "nsh";
import { isUnsupported, type PaneStreamEvent, type Store } from "../../store";
import { plainTextSource, type PaneSource } from "./PaneView";
import { ansiPalette, TerminalRenderer, VtScreen } from "./vt";

/** History kept from the stream snapshot (lines). */
export const STREAM_SCROLLBACK = 1000;
/** Lines per "Load earlier output" page (pane_read offset). */
export const PAGE_LINES = 200;
/** Output is drawn at most this often (ms); chunks in between are batched. */
export const FRAME_MS = 33;
/** A lagged / ended stream is watched again after this long (ms). */
export const REWATCH_MS = 500;
/** Focus mode on a host without the stream (stdio): the screen is read this often (ms). */
export const FOCUS_POLL_MS = 120;

/** The store's poll of a visible pane (4 Hz), for `pollMs`. */
export const POLL_MS = 250;

export type FeedMode = "idle" | "stream" | "poll";

export function createPaneFeed(store: Store) {
  /** stream: the VtScreen is the content; poll: store.paneText is (0.47 host or no stream). */
  const mode = signal<FeedMode>("idle");
  /** Bumped when the screen changed (once per frame at most). */
  const revision = signal(0);
  /** The screen's plain text (stream mode). */
  const screenText = signal("");
  /** Host columns (stream mode), else 0. */
  const cols = signal(0);
  /** Older history can be paged in; false once a page comes back empty. */
  const hasOlder = signal(true);
  const loadingOlder = signal(false);
  /** Focus mode: poll the screen fast (poll mode only; the stream is live anyway). */
  const fast = signal(false);
  /** The fast poller's last screen (null: none yet, show the store's polled text). */
  const fastText = signal<string | null>(null);
  /** The poll interval in use (ms), for tests and the frame bar: 0 when streaming or idle. */
  const pollMs = signal(0);
  let fastTimer: number | undefined;
  let fastBusy = false;
  /** Panes whose host refused a screen read with `unsupported:` (pre-0.48): no fast poll. */
  const noFast = new Set<string>();

  let vt = new VtScreen(80, 24, STREAM_SCROLLBACK * 5);
  let paneId: string | null = null;
  let stop: (() => void) | null = null;
  let unwatch: (() => void) | null = null;
  let frame: number | undefined;
  let rewatch: number | undefined;
  /** Panes whose host refused the stream (older host): poll them from now on. */
  const noStream = new Set<string>();

  const renderer = new TerminalRenderer();
  const plain = plainTextSource();
  let lastMode: FeedMode = "idle";

  const flush = () => {
    frame = undefined;
    cols.set(vt.cols);
    screenText.set(vt.plainText());
    revision.set(revision() + 1);
  };
  const schedule = () => {
    if (frame === undefined) frame = setTimeout(flush, FRAME_MS);
  };

  function poll(id: string): void {
    if (unwatch) return;
    unwatch = store.watchPane(id);
    mode.set("poll");
    syncFast();
  }

  function stopFast(): void {
    if (fastTimer !== undefined) clearInterval(fastTimer);
    fastTimer = undefined;
    fastText.set(null);
  }

  async function readFast(id: string): Promise<void> {
    if (fastBusy) return;
    fastBusy = true;
    try {
      const t = await store.paneReadAnsi(id, { screen: true });
      if (id === paneId && fastTimer !== undefined && fastText() !== t) fastText.set(t);
    } catch (e) {
      if (isUnsupported(e)) {
        noFast.add(id);
        syncFast();
      }
    } finally {
      fastBusy = false;
    }
  }

  /** Starts or stops the fast screen poll to match focus and mode; sets `pollMs`. */
  function syncFast(): void {
    const id = paneId;
    const on = !!id && fast() && mode() === "poll" && !noFast.has(id);
    if (on && fastTimer === undefined) {
      fastTimer = setInterval(() => void readFast(id!), FOCUS_POLL_MS);
      void readFast(id!);
    } else if (!on && fastTimer !== undefined) stopFast();
    pollMs.set(mode() !== "poll" ? 0 : on ? FOCUS_POLL_MS : POLL_MS);
  }

  function onEvent(id: string, e: PaneStreamEvent): void {
    if (id !== paneId) return;
    switch (e.type) {
      case "snapshot":
        vt.loadSnapshot(e);
        hasOlder.set(true);
        unwatch?.();
        unwatch = null;
        mode.set("stream");
        syncFast();
        if (frame !== undefined) clearTimeout(frame);
        flush();
        return;
      case "data":
        vt.write(e.text);
        schedule();
        return;
      case "resize":
        vt.resize(e.cols, e.rows);
        schedule();
        return;
      case "exit":
        // The pane closed: keep its last screen.
        stop = null;
        return;
      case "lagged":
      case "end":
        stop = null;
        rewatch = setTimeout(() => id === paneId && start(id), REWATCH_MS);
        return;
      case "error":
        stop = null;
        if (isUnsupported(e.message)) noStream.add(id);
        poll(id);
        return;
    }
  }

  function start(id: string): void {
    if (noStream.has(id)) return poll(id);
    stop = store.streamPane(id, (e) => onEvent(id, e), STREAM_SCROLLBACK);
  }

  return {
    mode,
    revision,
    cols,
    hasOlder,
    loadingOlder,
    fast,
    pollMs,
    /** Focus mode on/off: a fast screen poll while focused on a host without the stream. */
    setFast(on: boolean): void {
      fast.set(on);
      syncFast();
    },
    /** The pane's text: the stream's screen, the fast-polled screen (focus mode), or the polled text. */
    text: (): string =>
      mode() === "stream" ? screenText() : fastText() ?? (paneId ? store.paneText()[paneId] ?? "" : ""),
    /** The VtScreen (tests, copy). */
    screen: () => vt,
    /** Shows `id` (null: nothing). Returns the cleanup. */
    show(id: string | null): () => void {
      paneId = id;
      if (!id) return () => {};
      vt = new VtScreen(80, 24, STREAM_SCROLLBACK * 5);
      renderer.invalidate();
      start(id);
      return () => {
        stop?.();
        unwatch?.();
        stop = unwatch = null;
        if (frame !== undefined) clearTimeout(frame);
        if (rewatch !== undefined) clearTimeout(rewatch);
        frame = rewatch = undefined;
        paneId = null;
        mode.set("idle");
        syncFast();
      };
    },
    /** Pages older history in from pane_read (offset = lines back from the end). */
    async older(): Promise<void> {
      const id = paneId;
      if (!id || mode() !== "stream" || loadingOlder()) return;
      loadingOlder.set(true);
      try {
        const offset = vt.history.length + vt.rows;
        const page = await store.paneReadAnsi(id, { offset, lines: PAGE_LINES, ansi: true });
        if (id !== paneId) return;
        const rows = page.replace(/\n$/, "").split("\n");
        if (!page.trim()) hasOlder.set(false);
        else {
          vt.prependHistory(rows);
          if (rows.length < PAGE_LINES) hasOlder.set(false);
          flush();
        }
      } catch (e) {
        if (isUnsupported(e)) hasOlder.set(false);
        else throw e;
      } finally {
        loadingOlder.set(false);
      }
    },
    /** The PaneView source: the VtScreen in stream mode, else the polled text. */
    source: {
      update(term, text, force, view, wrap = 0) {
        const m = mode();
        if (m !== lastMode) {
          renderer.invalidate();
          plain.update(term, "", true);
          lastMode = m;
        }
        if (m === "stream") renderer.render(term, vt, view ?? { cols: vt.cols, rows: vt.rows }, force, wrap);
        else plain.update(term, text, force, view, wrap);
      },
    } as PaneSource,
    /** The Terminal palette: ANSI colours as theme tokens, drawn on the v3 surface. */
    palette: () => {
      const lookup = (n: string) => String(token(n as never));
      return { ...ansiPalette(colorScheme(), lookup), background: lookup("surface") };
    },
  };
}

export type PaneFeed = ReturnType<typeof createPaneFeed>;

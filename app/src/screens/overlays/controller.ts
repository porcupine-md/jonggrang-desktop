// Which window-level overlay is up (docs/design/README.md §5.7-5.8), and the
// recent items the palette lists first. Pure signals: no store, no UI.
//
// The shell (or anything else) opens overlays through a controller: the
// app-wide `overlays`, or one passed to <Overlays controller={…}> in tests.
import { signal } from "nsh";

export type OverlayState =
  | null
  | { kind: "palette"; query: string; scope?: "split"; exclude?: string | null }
  | { kind: "sessions" }
  | { kind: "shortcuts" };

/** Palette search prefixes (§3.7): `>` commands, `@` agents, `#` tasks, `/` files. */
export const PREFIXES = [">", "@", "#", "/"] as const;
export type Prefix = (typeof PREFIXES)[number];

export const MAX_RECENT = 8;

export type OverlayController = ReturnType<typeof createOverlayController>;

export function createOverlayController() {
  const current = signal<OverlayState>(null);
  /** Palette entry ids, most recent first. */
  const recent = signal<string[]>([]);

  return {
    current,
    recent,
    /** Cmd/Ctrl+K; `query` pre-fills it (`"@"` for Go to Agent…). */
    openPalette: (query = "") => current.set({ kind: "palette", query }),
    /**
     * ⌘\\ (BB-05): an agents-only "Split with…" picker. Enter on its first row splits with that
     * agent; no command (Approve …) is ever listed, so Enter can't run one. `exclude`: the agent
     * already shown.
     */
    openSplitPicker: (exclude: string | null = null) => current.set({ kind: "palette", query: "", scope: "split", exclude }),
    /** Cmd/Ctrl+P: the palette with `@` pre-filled. */
    openGoToAgent: () => current.set({ kind: "palette", query: "@" }),
    openSessions: () => current.set({ kind: "sessions" }),
    /** ⌘/ toggles the shortcut sheet (§3.7): a second press closes it. */
    openShortcuts: () => current.set(current()?.kind === "shortcuts" ? null : { kind: "shortcuts" }),
    close: () => current.set(null),
    isOpen: (kind: NonNullable<OverlayState>["kind"]) => current()?.kind === kind,
    /** Records a chosen palette entry for the empty-query "Recent" section. */
    remember(id: string): void {
      recent.set([id, ...recent().filter((x) => x !== id)].slice(0, MAX_RECENT));
    },
  };
}

/** The app-wide controller the shell drives. */
export const overlays = createOverlayController();

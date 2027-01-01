// Window-level overlays (§4.8, §5.7, §5.8), mounted once over the window by
// the shell: the Cmd/Ctrl+K palette (Go to Anything), the sessions/projects
// switcher and the Keyboard Shortcuts sheet. Context menus wrap rows in place
// (<ItemContextMenu>). Open them through a controller: the app-wide `overlays`
// (overlays.openPalette(), openGoToAgent(), openSessions(), openShortcuts()).
//
// Shell wiring: pass `menu={() => buildMenu(cmds())}` so the palette lists
// every menu command, and `keymap={keymap}` (shell/menu.ts, the §4 table): the
// one source of the ⌘/ sheet and of the shortcuts palette commands show. Point
// Help ▸ Keyboard Shortcuts / Cmd+P at `overlays.openShortcuts` / `openGoToAgent`.
import { effect, untracked } from "nsh";
import type { MenuItem } from "nsh/desktop";
import type { Store } from "../../store";
import type { ShellApi } from "../types";
import { overlays, type OverlayController } from "./controller";
import type { PaletteCommand } from "./entries";
import { type KeymapRow, withCardOptions } from "./keymap";
import { answerButtons } from "../agent/model";
import { isPlainQuestion } from "../../store/agentModel";
import { GoToAnything } from "./GoToAnything";
import { SessionsSwitcher } from "./SessionsSwitcher";
import { ShortcutsSheet } from "./ShortcutsSheet";

export interface OverlaysProps {
  store: Store;
  shell: ShellApi;
  /** Defaults to the app-wide `overlays`. */
  controller?: OverlayController;
  /** The shell's application menu (its key map). */
  menu?: () => readonly (MenuItem | null | undefined | false)[];
  /** Extra palette commands from the shell. */
  commands?: () => PaletteCommand[];
  /** The §4 keymap (shell/menu.ts keymap()). */
  keymap?: () => readonly KeymapRow[];
}

export function Overlays(props: OverlaysProps) {
  const c = () => props.controller ?? overlays;
  const menu = () => props.menu?.() ?? [];
  /** BB-24: the open card's options (the focused agent's prompt) for the sheet's Approvals group. */
  const cardOptions = () => {
    const name = props.store.focusedAgent();
    const n = name ? props.store.agentView(name)?.needsInput : null;
    return n && !isPlainQuestion(n) && !n.prompt ? answerButtons(n) : null;
  };
  const keymap = () => withCardOptions(props.keymap?.() ?? [], cardOptions());
  const state = () => c().current();
  // Crossing the phone / desktop breakpoint closes the palette: its phone and desktop forms differ.
  let lastLayout: string | undefined;
  effect(() => {
    const l = props.shell.layout();
    if (lastLayout !== undefined && l !== lastLayout) untracked(() => c().current()?.kind === "palette" && c().close());
    lastLayout = l;
  });
  return (
    <>
      <If when={state()?.kind === "palette"}>
        <GoToAnything
          store={props.store}
          shell={props.shell}
          controller={c()}
          menu={menu()}
          commands={props.commands?.()}
          keymap={keymap()}
          initialQuery={(state() as { query?: string } | null)?.query ?? ""}
          scope={(state() as { scope?: "split" } | null)?.scope}
          exclude={(state() as { exclude?: string | null } | null)?.exclude ?? null}
          onClose={c().close}
        />
      </If>
      <If when={state()?.kind === "sessions"}>
        <SessionsSwitcher store={props.store} shell={props.shell} onClose={c().close} />
      </If>
      <ShortcutsSheet open={state()?.kind === "shortcuts"} keymap={keymap()} onClose={c().close} />
    </>
  );
}

export { overlays, createOverlayController, PREFIXES, type OverlayController, type OverlayState, type Prefix } from "./controller";
export {
  paletteEntries,
  visibleEntries,
  seenPaths,
  taskV3Status,
  taskPill,
  agentOrder,
  SECTIONS,
  type PaletteCommand,
  type PaletteEntry,
  type PaletteRow,
  type PaletteMark,
  type PillTone,
  type EntryContext,
} from "./entries";
export { V3Palette, KeyHint, PaletteMarkView, StatusPill, type V3PaletteProps, type PaletteHint } from "./Palette";
export {
  formatShortcut,
  shortcutGroups,
  menuCommands,
  filterGroups,
  keyOf,
  withCardOptions,
  sheetColumns,
  SHEET_COLUMNS,
  type KeymapRow,
  type ShortcutGroup,
  type ShortcutRow,
  type MenuCommand,
  type CardOption,
} from "./keymap";
export { menuEntries, runMenu, isShell, newShellLabel, canNewShell, openNewShell, closeShellSpec, closeRefusal, type MenuContext } from "./menus";
export { shellPanes, shellName, shellSubtitle } from "./status";
export { GoToAnything, splitRows, type GoToAnythingProps } from "./GoToAnything";
export { SessionsSwitcher, switchEntries, type SessionsSwitcherProps } from "./SessionsSwitcher";
export { ShortcutsSheet, type ShortcutsSheetProps } from "./ShortcutsSheet";
export { ItemContextMenu, type ItemContextMenuProps } from "./ItemContextMenu";

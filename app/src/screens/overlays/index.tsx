// Window-level overlays (§4.8, §5.7, §5.8), mounted once over the window by
// the shell: the Cmd/Ctrl+K palette (Go to Anything), the sessions/projects
// switcher and the Keyboard Shortcuts sheet. Context menus wrap rows in place
// (<ItemContextMenu>). Open them through a controller: the app-wide `overlays`
// (overlays.openPalette(), openGoToAgent(), openSessions(), openShortcuts()).
//
// Shell wiring: pass `menu={() => buildMenu(cmds())}` so the palette lists
// every menu command and the sheet shows the live key map, and point the
// Help ▸ Keyboard Shortcuts / Cmd+P items at `overlays.openShortcuts` /
// `overlays.openGoToAgent`.
import { effect, untracked } from "nsh";
import type { MenuItem } from "nsh/desktop";
import type { Store } from "../../store";
import type { ShellApi } from "../types";
import { overlays, type OverlayController } from "./controller";
import type { PaletteCommand } from "./entries";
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
}

export function Overlays(props: OverlaysProps) {
  const c = () => props.controller ?? overlays;
  const menu = () => props.menu?.() ?? [];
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
          initialQuery={(state() as { query?: string } | null)?.query ?? ""}
          onClose={c().close}
        />
      </If>
      <If when={state()?.kind === "sessions"}>
        <SessionsSwitcher store={props.store} shell={props.shell} onClose={c().close} />
      </If>
      <ShortcutsSheet open={state()?.kind === "shortcuts"} menu={menu()} onClose={c().close} />
    </>
  );
}

export { overlays, createOverlayController, PREFIXES, type OverlayController, type OverlayState, type Prefix } from "./controller";
export { paletteEntries, visibleEntries, seenPaths, taskV3Status, type PaletteCommand, type PaletteEntry, type PaletteRow, type PaletteMark, type EntryContext } from "./entries";
export { V3Palette, KeyHint, PaletteMarkView, type V3PaletteProps, type PaletteHint } from "./Palette";
export { formatShortcut, shortcutGroups, menuCommands, filterGroups, type ShortcutGroup, type ShortcutRow, type MenuCommand } from "./keymap";
export { menuEntries, runMenu, isShell, type MenuContext } from "./menus";
export { GoToAnything, type GoToAnythingProps } from "./GoToAnything";
export { SessionsSwitcher, switchEntries, type SessionsSwitcherProps } from "./SessionsSwitcher";
export { ShortcutsSheet, type ShortcutsSheetProps } from "./ShortcutsSheet";
export { ItemContextMenu, type ItemContextMenuProps } from "./ItemContextMenu";

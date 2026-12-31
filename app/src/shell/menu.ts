// The application menu (docs/design/README.md §4.3) and its platform
// shortcuts (§5.9). The menu is the one place shortcuts are bound: macOS shows
// it in the menu bar, Linux keeps its shortcuts and shows the same tree behind
// the toolbar's ☰ (Menu.popup). Items with no API behind them are left out.
import { platform } from "nsh";
import type { MenuItem } from "nsh/desktop";
import type { ViewId } from "../screens";

/** macOS uses Cmd (`mod`); Linux sometimes needs another binding (§5.9 table). */
export const isMac = () => platform.os === "macos" || platform.os === "ios";
const k = (mac: string, linux: string) => (isMac() ? mac : linux);

export const SHORTCUTS = {
  palette: () => "mod+k",
  goToAgent: () => "mod+p",
  newAgent: () => "mod+t",
  newShell: () => "mod+shift+t",
  newTask: () => "mod+shift+n",
  closeTab: () => "mod+w",
  closeSplit: () => k("mod+alt+w", "ctrl+alt+w"),
  settings: () => "mod+,",
  toggleSidebar: () => k("ctrl+mod+s", "ctrl+shift+b"),
  toggleInspector: () => k("mod+alt+i", "ctrl+alt+i"),
  splitRight: () => k("mod+d", "ctrl+shift+d"),
  splitDown: () => k("mod+shift+d", "ctrl+shift+e"),
  back: () => k("mod+[", "alt+left"),
  forward: () => k("mod+]", "alt+right"),
  nextNeeding: () => "mod+j",
  nextTab: () => k("mod+shift+]", "ctrl+pagedown"),
  prevTab: () => k("mod+shift+[", "ctrl+pageup"),
  tab: (n: number) => k(`mod+${n}`, `alt+${n}`),
  nextSplit: () => k("mod+alt+right", "ctrl+alt+right"),
  prevSplit: () => k("mod+alt+left", "ctrl+alt+left"),
  shortcuts: () => k("mod+/", "ctrl+shift+/"),
  view: (n: number) => `mod+shift+${n}`,
};

/** Readable form of a shortcut for tooltips and the palette (`⌘K`, `Ctrl+K`). */
export function shortcutLabel(s: string): string {
  const parts = s.split("+");
  if (isMac()) {
    const glyph: Record<string, string> = { mod: "⌘", cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", enter: "↩", left: "←", right: "→" };
    return parts.map((p) => glyph[p] ?? p.toUpperCase()).join("");
  }
  const name: Record<string, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift", pagedown: "PgDn", pageup: "PgUp", left: "←", right: "→" };
  return parts.map((p) => name[p] ?? p.toUpperCase()).join("+");
}

/** What the menu acts on: the shell's commands, and what is enabled now. */
export interface MenuCommands {
  palette(): void;
  /** Go to Agent… (the palette scoped to `@`). */
  goToAgent(): void;
  /** The Keyboard Shortcuts sheet. */
  shortcuts(): void;
  showView(view: ViewId): void;
  toggleSidebar(): void;
  toggleInspector(): void;
  sidebarShown(): boolean;
  inspectorShown(): boolean;
  splitRight(): void;
  splitDown(): void;
  closeTab(): void;
  closeSplit(): void;
  canSplit(): boolean;
  hasSplit(): boolean;
  back(): void;
  forward(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  nextTab(): void;
  prevTab(): void;
  selectTab(index: number): void;
  tabCount(): number;
  nextSplit(): void;
  prevSplit(): void;
  nextNeeding(): void;
  machines(): string[];
  openMachine(name: string): void;
  /** Selected agent actions; null hides them (no agent, or read-only). */
  approve: (() => void) | null;
  interrupt: (() => void) | null;
}

const VIEWS: [ViewId, string][] = [
  ["inbox", "Inbox"],
  ["activity", "Activity"],
  ["board", "Board"],
  ["files", "Files"],
  ["memory", "Memory"],
];

export function buildMenu(c: MenuCommands): MenuItem[] {
  const S = SHORTCUTS;
  return [
    isMac() && {
      label: "Jonggrang",
      submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "showAll" }, { type: "separator" }, { role: "quit" }],
    },
    {
      label: "File",
      submenu: [
        { label: "Pair Machine…", onSelect: () => c.showView("machines") },
        { type: "separator" },
        { label: "Close Tab", shortcut: S.closeTab(), disabled: c.tabCount() < 2, onSelect: c.closeTab },
        { type: "separator" },
        !isMac() && { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
    },
    {
      label: "View",
      submenu: [
        { label: c.sidebarShown() ? "Hide Sidebar" : "Show Sidebar", shortcut: S.toggleSidebar(), onSelect: c.toggleSidebar },
        { label: c.inspectorShown() ? "Hide Inspector" : "Show Inspector", shortcut: S.toggleInspector(), onSelect: c.toggleInspector },
        { type: "separator" },
        ...VIEWS.map(([id, label], i): MenuItem => ({ label, shortcut: S.view(i + 1), onSelect: () => c.showView(id) })),
        { label: "Machines", onSelect: () => c.showView("machines") },
        { type: "separator" },
        { label: "Split Right", shortcut: S.splitRight(), disabled: !c.canSplit(), onSelect: c.splitRight },
        { label: "Split Down", shortcut: S.splitDown(), disabled: !c.canSplit(), onSelect: c.splitDown },
        { label: "Close Split", shortcut: S.closeSplit(), disabled: !c.hasSplit(), onSelect: c.closeSplit },
        { type: "separator" },
        { role: "toggleFullScreen" },
      ],
    },
    {
      label: "Go",
      submenu: [
        { label: "Back", shortcut: S.back(), disabled: !c.canGoBack(), onSelect: c.back },
        { label: "Forward", shortcut: S.forward(), disabled: !c.canGoForward(), onSelect: c.forward },
        { type: "separator" },
        { label: "Go to Anything…", shortcut: S.palette(), onSelect: c.palette },
        { label: "Go to Agent…", shortcut: S.goToAgent(), onSelect: c.goToAgent },
        { label: "Next Needing You", shortcut: S.nextNeeding(), onSelect: c.nextNeeding },
        { type: "separator" },
        { label: "Next Tab", shortcut: S.nextTab(), onSelect: c.nextTab },
        { label: "Previous Tab", shortcut: S.prevTab(), onSelect: c.prevTab },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
          (n): MenuItem => ({ label: `Tab ${n}`, shortcut: S.tab(n), disabled: n > c.tabCount(), onSelect: () => c.selectTab(n - 1) }),
        ),
        { label: "Next Split", shortcut: S.nextSplit(), disabled: !c.hasSplit(), onSelect: c.nextSplit },
        { label: "Previous Split", shortcut: S.prevSplit(), disabled: !c.hasSplit(), onSelect: c.prevSplit },
        c.machines().length > 0 && {
          label: "Machines",
          submenu: c.machines().map((m): MenuItem => ({ label: m, onSelect: () => c.openMachine(m) })),
        },
      ],
    },
    (c.approve || c.interrupt) && {
      label: "Agent",
      submenu: [
        c.interrupt && { label: "Send Esc (Interrupt)", shortcut: "mod+.", onSelect: c.interrupt },
        c.approve && { label: "Approve Task", shortcut: "mod+shift+a", onSelect: c.approve },
      ],
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    { label: "Help", submenu: [{ label: "Keyboard Shortcuts", shortcut: S.shortcuts(), onSelect: c.shortcuts }] },
  ].filter(Boolean) as MenuItem[];
}

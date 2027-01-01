// The application menu (docs/design/README.md §4.3) and its platform
// shortcuts (§5.9). The menu is the one place shortcuts are bound: macOS shows
// it in the menu bar, Linux keeps its shortcuts and shows the same tree behind
// the toolbar's ☰ (Menu.popup). Items with no API behind them are left out.
import { platform, signal } from "nsh";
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
  // v4 §4: views, agents, attention, composer.
  board: () => "mod+1",
  agents: () => "mod+2",
  inbox: () => "mod+3",
  /** Jump to agent row `n` (1-6): ⌘4…⌘9. */
  agent: (n: number) => `mod+${n + 3}`,
  cycleAgents: () => "ctrl+tab",
  cycleAgentsBack: () => "ctrl+shift+tab",
  nextNeedsYou: () => "mod+alt+a",
  focusComposer: () => "mod+l",
  nextSplit: () => k("mod+alt+right", "ctrl+alt+right"),
  prevSplit: () => k("mod+alt+left", "ctrl+alt+left"),
  shortcuts: () => k("mod+/", "ctrl+shift+/"),
};

/**
 * The §4 keyboard table (design/v4-SPEC.md), one source for the shortcut sheet and the palette.
 * `keys` are display strings of the platform (⌘ on macOS, Ctrl elsewhere); `bound` says whether
 * the shell binds the key itself (the others belong to the screen that has the focus).
 */
export interface KeymapEntry {
  group: "Navigate" | "Agent" | "Board" | "Split" | "Approvals" | "Inbox" | "Review" | "Help";
  keys: string;
  action: string;
  bound: boolean;
}

export function keymap(): KeymapEntry[] {
  const L = shortcutLabel;
  const S = SHORTCUTS;
  return [
    { group: "Navigate", keys: `${L(S.board())} / ${L(S.agents())} / ${L(S.inbox())}`, action: "Board / Agents / Inbox", bound: true },
    { group: "Navigate", keys: `${L(S.agent(1))}…${L(S.agent(6))}, ${L(S.cycleAgents())}`, action: "Jump to agent n / cycle agents", bound: true },
    { group: "Navigate", keys: L(S.nextNeedsYou()), action: "Next needs-you item", bound: true },
    { group: "Agent", keys: `${L("mod+j")} / ${L("mod+t")}`, action: "Conversation / Terminal tab", bound: false },
    { group: "Agent", keys: L(S.focusComposer()), action: "Focus the composer (on the Board: talk to the lead)", bound: true },
    { group: "Agent", keys: `⏎ / ${L("shift+enter")} / ${L("mod+enter")}`, action: "Send or queue / newline / type into the terminal", bound: false },
    { group: "Agent", keys: "Esc", action: "Stop the agent / Deny / close the drawer", bound: false },
    { group: "Approvals", keys: "1 / 2 / 3", action: "Approve once / session / always", bound: false },
    { group: "Split", keys: `${L("mod+\\")}, ${L("mod+alt+left")} / ${L("mod+alt+right")}`, action: "Split, move focus", bound: false },
    { group: "Board", keys: "N, /", action: "New task, filter", bound: false },
    { group: "Review", keys: `${L("mod+enter")}, ${L("mod+shift+r")}`, action: "Approve, reject with comments", bound: false },
    { group: "Help", keys: `${L(S.palette())}, ${L(S.shortcuts())}`, action: "Palette, shortcut sheet", bound: true },
    { group: "Inbox", keys: "J / K, E", action: "Move, mark done", bound: false },
    { group: "Inbox", keys: "R", action: "Retry a failed gate", bound: false },
    { group: "Review", keys: "C", action: "Comment on the focused diff line", bound: false },
  ];
}

/**
 * ⌘L: a screen with a composer focuses it when this changes (the agent workspace; on the Board,
 * the lead composer). The value is a counter; react to changes, not to the value.
 */
export const composerFocusRequest = signal(0);
export const requestComposerFocus = () => composerFocusRequest.set(composerFocusRequest() + 1);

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
  /** ⌘2: the last selected agent, else the first. */
  showAgents(): void;
  /** ⌘4…⌘9: agent row `index` (0-based). */
  selectAgent(index: number): void;
  agentCount(): number;
  cycleAgent(delta: number): void;
  /** Whether Close Tab applies (tablet and desktop keep one view: no). */
  tabCount(): number;
  nextSplit(): void;
  prevSplit(): void;
  /** ⌥⌘A: the next needs-you item, from anywhere. */
  nextNeedsYou(): void;
  /** ⌘L: focus the composer. */
  focusComposer(): void;
  machines(): string[];
  openMachine(name: string): void;
  /** Selected agent actions; null hides them (no agent, or read-only). */
  approve: (() => void) | null;
  interrupt: (() => void) | null;
}

/** Views without a §4 key (Board, Agents and Inbox have ⌘1-3). */
const VIEWS: [ViewId, string][] = [
  ["activity", "Activity"],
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
        { label: "Board", shortcut: S.board(), onSelect: () => c.showView("board") },
        { label: "Agents", shortcut: S.agents(), onSelect: c.showAgents },
        { label: "Inbox", shortcut: S.inbox(), onSelect: () => c.showView("inbox") },
        ...VIEWS.map(([id, label]): MenuItem => ({ label, onSelect: () => c.showView(id) })),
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
        { label: "Next Needing You", shortcut: S.nextNeedsYou(), onSelect: c.nextNeedsYou },
        { label: "Focus Composer", shortcut: S.focusComposer(), onSelect: c.focusComposer },
        { type: "separator" },
        { label: "Next Agent", shortcut: S.cycleAgents(), disabled: c.agentCount() < 1, onSelect: () => c.cycleAgent(1) },
        { label: "Previous Agent", shortcut: S.cycleAgentsBack(), disabled: c.agentCount() < 1, onSelect: () => c.cycleAgent(-1) },
        ...[1, 2, 3, 4, 5, 6].map(
          (n): MenuItem => ({ label: `Agent ${n}`, shortcut: S.agent(n), disabled: n > c.agentCount(), onSelect: () => c.selectAgent(n - 1) }),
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

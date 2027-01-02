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
  toggleSidebar: () => k("ctrl+mod+s", "ctrl+alt+b"),
  toggleInspector: () => k("mod+alt+i", "ctrl+alt+i"),
  splitRight: () => k("mod+d", "ctrl+shift+d"),
  splitDown: () => k("mod+shift+d", "ctrl+shift+e"),
  back: () => k("mod+[", "alt+left"),
  forward: () => k("mod+]", "alt+right"),
  // v4 §4, v6 F13: agents on the digits (⌘1…⌘9, the sidebar's rows), views on ⇧ letters.
  board: () => "mod+shift+b",
  agents: () => "mod+shift+a",
  inbox: () => "mod+shift+i",
  /** Jump to agent row `n` (1-9): ⌘1…⌘9. */
  agent: (n: number) => `mod+${n}`,
  /** How many agent rows have a digit. */
  agentKeys: 9,
  /** Agent ▸ Approve Task (⌘⇧A is the Agents view since F13). */
  approveTask: () => "mod+shift+enter",
  cycleAgents: () => "ctrl+tab",
  cycleAgentsBack: () => "ctrl+shift+tab",
  nextNeedsYou: () => "mod+alt+a",
  focusComposer: () => "mod+l",
  nextSplit: () => k("mod+alt+right", "ctrl+alt+right"),
  prevSplit: () => k("mod+alt+left", "ctrl+alt+left"),
  shortcuts: () => k("mod+/", "ctrl+shift+/"),
  /** Also opens the sheet: ⌘/ on macOS (the same key), Ctrl+/ on Linux. */
  shortcutsAlt: () => "mod+/",
  /** Split with another agent (the palette picks it): ⌘\\ / Ctrl+\\. */
  split: () => "mod+\\",
};

/** Keys that type a symbol with Shift on the US layout (`shift+/` is `?`). */
const SHIFTED_SYMBOL = /^([0-9]|[/\\[\],.;'`=-]|plus|minus)$/;

/**
 * Whether a menu shortcut needs a keymap binding beside its menu accelerator on this platform.
 * GTK never matches a menu accelerator whose key is Shift plus a punctuation mark or digit
 * (X11 reports Shift+/ as the keysym `question`, not `slash`): under Xvfb Ctrl+Shift+/ never
 * chose Keyboard Shortcuts while Ctrl+/ and Ctrl+K did. macOS menus match them.
 */
export function needsKeyFallback(shortcut: string, mac = isMac()): boolean {
  if (mac) return false;
  const parts = shortcut.toLowerCase().split("+");
  const key = parts[parts.length - 1] === "" ? "plus" : parts[parts.length - 1];
  return parts.slice(0, -1).includes("shift") && SHIFTED_SYMBOL.test(key);
}

/** Every enabled-or-not menu item with a shortcut, flattened (submenus included). */
function menuShortcuts(items: MenuItem[]): { shortcut: string; item: MenuItem & { onSelect?: () => void; disabled?: boolean } }[] {
  const out: { shortcut: string; item: MenuItem & { onSelect?: () => void; disabled?: boolean } }[] = [];
  for (const it of items) {
    if (!it || "type" in it) continue;
    const sub = (it as { submenu?: MenuItem[] }).submenu;
    if (sub) out.push(...menuShortcuts(sub.filter(Boolean) as MenuItem[]));
    const sc = (it as { shortcut?: string }).shortcut;
    if (sc) out.push({ shortcut: sc, item: it });
  }
  return out;
}

/**
 * The keymap bindings the shell adds beside the application menu (menu accelerators stay the
 * primary binding, shown in the menu): each menu shortcut `needsKeyFallback` says GTK misses,
 * choosing the same item (when enabled) through `menu()` at press time, plus the sheet's
 * Ctrl+/ alias on Linux. Bind them with `{ when: "always" }`, as menu items choose.
 */
export function keyFallbacks(menu: () => MenuItem[], c: Pick<MenuCommands, "shortcuts" | "settings">, mac = isMac()): Record<string, () => void> {
  const out: Record<string, () => void> = {};
  for (const { shortcut } of menuShortcuts(menu())) {
    if (!needsKeyFallback(shortcut, mac)) continue;
    out[shortcut] = () => {
      const hit = menuShortcuts(menu()).find((x) => x.shortcut === shortcut && !x.item.disabled);
      hit?.item.onSelect?.();
    };
  }
  if (!mac) out[SHORTCUTS.shortcutsAlt()] = () => c.shortcuts();
  // Ctrl+, is a menu accelerator, but Linux shows the menu only as a popup, and under Xvfb (no
  // window manager) the accelerator never fired (BB-09): bind it here too. Opening is idempotent.
  if (!mac && c.settings) out[SHORTCUTS.settings()] = () => c.settings?.();
  return out;
}

/**
 * The §4 keyboard table (design/v4-SPEC.md), the one source for the ⌘/ shortcut sheet and the
 * shortcuts the ⌘K palette shows. One row per action as the sheet draws it (10-shortcuts.png).
 * `keys` are keycaps in the platform's form (⌘ on macOS, Ctrl elsewhere; "…" is a range);
 * `bound` says whether the shell binds the key itself (the others belong to the screen with the
 * focus). `id` is stable: the palette looks shortcuts up by it.
 */
export interface KeymapEntry {
  id: string;
  group: "Navigate" | "Board" | "Agent" | "Split" | "Approvals" | "Inbox" | "Review" | "Help";
  action: string;
  keys: string[];
  bound: boolean;
}

export function keymap(): KeymapEntry[] {
  const L = shortcutLabel;
  const S = SHORTCUTS;
  return [
    { id: "views", group: "Navigate", action: "Board, Agents, Inbox", keys: [L(S.board()), L(S.agents()), L(S.inbox())], bound: true },
    { id: "agent", group: "Navigate", action: "Jump to agent n", keys: [L(S.agent(1)), "…", L(S.agent(S.agentKeys))], bound: true },
    { id: "cycle", group: "Navigate", action: "Cycle agents", keys: [L(S.cycleAgents())], bound: true },
    { id: "next-needs-you", group: "Navigate", action: "Next needs-you item", keys: [L(S.nextNeedsYou())], bound: true },
    { id: "palette", group: "Navigate", action: "Palette", keys: [L(S.palette())], bound: true },
    { id: "new-task", group: "Board", action: "New task (to the lead)", keys: ["N"], bound: false },
    { id: "filter", group: "Board", action: "Filter tasks", keys: ["/"], bound: false },
    { id: "open-drawer", group: "Board", action: "Open the task drawer", keys: [L("enter")], bound: false },
    { id: "message-lead", group: "Board", action: "Message the lead", keys: [L(S.focusComposer())], bound: true },
    { id: "close-drawer", group: "Board", action: "Close the drawer", keys: [L("escape")], bound: false },
    { id: "tabs", group: "Agent", action: "Conversation / Terminal", keys: [L("mod+j"), L("mod+t")], bound: false },
    { id: "composer", group: "Agent", action: "Focus the composer", keys: [L(S.focusComposer())], bound: true },
    { id: "send", group: "Agent", action: "Send, or queue if busy", keys: [L("enter")], bound: false },
    { id: "newline", group: "Agent", action: "New line", keys: [L("shift+enter")], bound: false },
    { id: "type-terminal", group: "Agent", action: "Type into the terminal", keys: [L("mod+enter")], bound: false },
    { id: "stop", group: "Agent", action: "Stop the agent", keys: [L("escape")], bound: false },
    { id: "split", group: "Split", action: "Split with another agent", keys: [L(S.split())], bound: true },
    { id: "move-focus", group: "Split", action: "Move focus", keys: [L(S.prevSplit()), L(S.nextSplit())], bound: true },
    { id: "allow-once", group: "Approvals", action: "Allow once", keys: ["1"], bound: false },
    // BB-24: what 2, 3 … do depends on the prompt ("Auto mode", "Always allow printf *"): the
    // sheet shows the open card's own options instead (overlays/keymap.ts withCardOptions).
    { id: "allow-other", group: "Approvals", action: "The card's other options", keys: ["2…9"], bound: false },
    { id: "deny", group: "Approvals", action: "Deny", keys: [L("escape")], bound: false },
    { id: "inbox-move", group: "Inbox", action: "Next / previous item", keys: ["J", "K"], bound: false },
    { id: "mark-done", group: "Inbox", action: "Mark done", keys: ["E"], bound: false },
    { id: "retry", group: "Inbox", action: "Retry a failed gate", keys: ["R"], bound: false },
    { id: "approve", group: "Review", action: "Approve", keys: [L("mod+enter")], bound: false },
    { id: "reject", group: "Review", action: "Reject with comments", keys: [L("mod+shift+r")], bound: false },
    { id: "comment", group: "Review", action: "Comment on the line", keys: ["C"], bound: false },
    { id: "shortcuts", group: "Help", action: "Shortcut sheet", keys: [L(S.shortcuts())], bound: true },
  ];
}

/**
 * ⌘L: a screen with a composer focuses it when this changes. The agent workspace's Composer
 * focuses its input by itself. The Board opens its docked composer to the lead
 * (`<Composer recipient="lead" prefix="to" autoFocus onClose={…} />` from screens/agent) and closes
 * it on Esc. The value is a counter: react to changes, not to the value, and ignore the value it
 * has when the screen mounts.
 */
export const composerFocusRequest = signal(0);
export const requestComposerFocus = () => composerFocusRequest.set(composerFocusRequest() + 1);

/** Readable form of a shortcut for tooltips and the palette (`⌘K`, `Ctrl+K`). */
export function shortcutLabel(s: string): string {
  const parts = s.split("+");
  if (isMac()) {
    const glyph: Record<string, string> = { mod: "⌘", cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", enter: "⏎", escape: "esc", tab: "⇥", left: "←", right: "→" };
    return parts.map((p) => glyph[p] ?? p.toUpperCase()).join("");
  }
  const name: Record<string, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift", enter: "⏎", escape: "Esc", tab: "Tab", pagedown: "PgDn", pageup: "PgUp", left: "←", right: "→" };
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
  /** ⌘\\ (BB-05): the agents-only "Split with…" picker; without it, Split Right's palette. */
  splitAgent?(): void;
  /** Settings… (⌘,): the desktop's settings page (Machines, with Appearance). */
  settings?(): void;
  closeTab(): void;
  closeSplit(): void;
  canSplit(): boolean;
  hasSplit(): boolean;
  back(): void;
  forward(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  /** ⌘⇧A: the last selected agent, else the first. */
  showAgents(): void;
  /** ⌘1…⌘9: agent row `index` (0-based). */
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

/** Views without a §4 key (Board, Agents and Inbox have ⌘⇧B / A / I). */
const VIEWS: [ViewId, string][] = [
  ["activity", "Activity"],
  ["files", "Files"],
  ["memory", "Memory"],
];

/** Settings… on ⌘, (macOS: the app menu; Linux: File). It also joins the ⌘K palette as a command. */
const settingsItem = (c: MenuCommands): MenuItem | false =>
  !!c.settings && { label: "Settings…", shortcut: SHORTCUTS.settings(), onSelect: c.settings };

export function buildMenu(c: MenuCommands): MenuItem[] {
  const S = SHORTCUTS;
  return [
    isMac() && {
      label: "Jonggrang",
      submenu: [{ role: "about" }, { type: "separator" }, settingsItem(c), { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "showAll" }, { type: "separator" }, { role: "quit" }],
    },
    {
      label: "File",
      submenu: [
        { label: "Pair Machine…", onSelect: () => c.showView("machines") },
        !isMac() && settingsItem(c),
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
        { label: "Split with Agent…", shortcut: S.split(), disabled: !c.canSplit(), onSelect: c.splitAgent ?? c.splitRight },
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
        ...Array.from({ length: S.agentKeys }, (_, i) => i + 1).map(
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
        c.approve && { label: "Approve Task", shortcut: S.approveTask(), onSelect: c.approve },
      ],
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    { label: "Help", submenu: [{ label: "Keyboard Shortcuts", shortcut: S.shortcuts(), onSelect: c.shortcuts }] },
  ].filter(Boolean) as MenuItem[];
}

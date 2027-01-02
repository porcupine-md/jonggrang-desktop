// The Keyboard Shortcuts sheet's data (§5.8, §5.9), generated from the
// shell's key map: the application menu tree (`buildMenu` in src/shell/menu.ts,
// passed in as `MenuItem[]`), where every platform shortcut is bound. Grouped
// like the menus; roles without a label or shortcut are left out.
import { platform } from "nsh";
import type { MenuItem } from "nsh/desktop";

export interface ShortcutRow {
  /** Menu path below the group, e.g. "Machines › devbox" or "Close Tab". */
  label: string;
  /** The raw binding (`mod+shift+3`). */
  shortcut: string;
  /** Its readable form for this platform (`⇧⌘3`, `Ctrl+Shift+3`). */
  display: string;
  /** The item is disabled right now. */
  disabled: boolean;
  /** Runs the menu item (null when it has no handler). */
  run: (() => void) | null;
}

export interface ShortcutGroup {
  /** The top-level menu: File, View, Go… */
  title: string;
  rows: ShortcutRow[];
}

const isMac = () => platform.os === "macos" || platform.os === "ios";

const MAC_GLYPH: Record<string, string> = {
  mod: "⌘", cmd: "⌘", command: "⌘", meta: "⌘", ctrl: "⌃", control: "⌃", alt: "⌥", option: "⌥", opt: "⌥", shift: "⇧",
  enter: "↩", escape: "⎋", tab: "⇥", backspace: "⌫", delete: "⌦", left: "←", right: "→", up: "↑", down: "↓",
  pageup: "⇞", pagedown: "⇟", space: "Space", plus: "=", minus: "-",
};
const OTHER_NAME: Record<string, string> = {
  mod: "Ctrl", ctrl: "Ctrl", control: "Ctrl", cmd: "Super", meta: "Super", alt: "Alt", option: "Alt", opt: "Alt", shift: "Shift",
  enter: "Return", escape: "Esc", tab: "Tab", backspace: "Backspace", delete: "Del", left: "←", right: "→", up: "↑", down: "↓",
  pageup: "PgUp", pagedown: "PgDn", space: "Space", plus: "=", minus: "-",
};

/** `mod+shift+k` → `⇧⌘K` on macOS, `Ctrl+Shift+K` elsewhere. */
export function formatShortcut(s: string, mac: boolean = isMac()): string {
  const parts = s.toLowerCase().split("+").filter(Boolean);
  if (mac) {
    // macOS order: ⌃ ⌥ ⇧ ⌘, then the key.
    const order = ["ctrl", "control", "alt", "option", "opt", "shift", "mod", "cmd", "command", "meta"];
    const mods = parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return [...mods, parts[parts.length - 1] ?? ""].map((p) => MAC_GLYPH[p] ?? p.toUpperCase()).join("");
  }
  return parts.map((p) => OTHER_NAME[p] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join("+");
}

type Item = MenuItem | null | undefined | false;

function walk(items: readonly Item[], prefix: string, out: ShortcutRow[]): void {
  for (const it of items) {
    if (!it || "type" in it) continue;
    const label = it.label ?? "";
    if (it.submenu) {
      walk(it.submenu, label ? (prefix ? `${prefix} › ${label}` : label) : prefix, out);
      continue;
    }
    if (!it.shortcut || !label) continue;
    out.push({
      label: prefix ? `${prefix} › ${label}` : label,
      shortcut: it.shortcut,
      display: formatShortcut(it.shortcut),
      disabled: !!it.disabled,
      run: it.onSelect ? () => it.onSelect!() : null,
    });
  }
}

/** The menu tree → shortcut groups, one per top-level menu that binds any. */
export function shortcutGroups(menu: readonly Item[]): ShortcutGroup[] {
  const groups: ShortcutGroup[] = [];
  for (const top of menu) {
    if (!top || "type" in top || !top.submenu) continue;
    const rows: ShortcutRow[] = [];
    walk(top.submenu, "", rows);
    if (rows.length) groups.push({ title: top.label ?? "", rows });
  }
  return groups;
}

/** Every menu command with a handler (shortcut or not): palette "Commands". */
export interface MenuCommand {
  /** Stable id: the menu path. */
  id: string;
  label: string;
  /** The menu it lives in. */
  group: string;
  shortcut?: string;
  disabled: boolean;
  run: () => void;
}

export function menuCommands(menu: readonly Item[]): MenuCommand[] {
  const out: MenuCommand[] = [];
  const visit = (items: readonly Item[], group: string, path: string) => {
    for (const it of items) {
      if (!it || "type" in it) continue;
      const label = it.label ?? "";
      const p = path ? `${path} › ${label}` : label;
      if (it.submenu) visit(it.submenu, group || label, group ? p : "");
      else if (label && it.onSelect) {
        const run = it.onSelect;
        out.push({ id: `${group}/${p}`, label: p, group, shortcut: it.shortcut, disabled: !!it.disabled, run: () => run() });
      }
    }
  };
  visit(menu, "", "");
  return out;
}

/** Rows whose label, menu or binding contains `query` (case-insensitive). */
export function filterGroups(groups: ShortcutGroup[], query: string): ShortcutGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => ({
      ...g,
      rows: g.title.toLowerCase().includes(q)
        ? g.rows
        : g.rows.filter((r) => r.label.toLowerCase().includes(q) || r.display.toLowerCase().includes(q) || r.shortcut.includes(q)),
    }))
    .filter((g) => g.rows.length > 0);
}

// ---------------------------------------------------------------- the v4 §4 keymap

/**
 * One row of the §4 keyboard table (design/v4-SPEC.md), as the shell's `keymap()` (shell/menu.ts)
 * gives it: the single source for the ⌘/ sheet and the shortcuts palette commands show. `keys`
 * are keycaps already in the platform's form; "…" marks a range (⌘4 … ⌘9).
 */
export interface KeymapRow {
  id: string;
  group: string;
  action: string;
  keys: readonly string[];
}

/** The shortcut of keymap row `id` for a palette command: its `index`th key, else all its keys. */
export function keyOf(keymap: readonly KeymapRow[], id: string, index?: number): string | undefined {
  const row = keymap.find((r) => r.id === id);
  if (!row) return undefined;
  return index === undefined ? row.keys.join(" ") : row.keys[index];
}

/** The ⌘/ sheet's three columns (10-shortcuts.png). A group not named here is left out (Help sits in the title). */
export const SHEET_COLUMNS: readonly (readonly string[])[] = [
  ["Navigate", "Board"],
  ["Agent", "Split"],
  ["Approvals", "Inbox", "Review"],
];

/** The keymap's rows by sheet column and group, in keymap order. */
export function sheetColumns(keymap: readonly KeymapRow[]): { group: string; rows: KeymapRow[] }[][] {
  return SHEET_COLUMNS.map((groups) =>
    groups.map((group) => ({ group, rows: keymap.filter((r) => r.group === group) })).filter((g) => g.rows.length > 0),
  );
}

/** One answer of an open approval card, as the sheet lists it. */
export interface CardOption {
  key: string;
  label: string;
  hint: string;
  role: "deny" | "once" | "other";
}

/**
 * BB-24: the keymap with its Approvals rows replaced by the open card's own options (1 "Allow
 * once", 2 "Auto mode", esc "Deny"), so the sheet and the card's key chips agree. Without a
 * card (`buttons` empty) the keymap's generic rows stay.
 */
export function withCardOptions(rows: readonly KeymapRow[], buttons: readonly CardOption[] | null | undefined): readonly KeymapRow[] {
  if (!buttons || buttons.length === 0) return rows;
  const at = rows.findIndex((r) => r.group === "Approvals");
  if (at < 0) return rows;
  const escKeys = rows.find((r) => r.id === "deny")?.keys ?? ["esc"];
  const answers = buttons
    .filter((b) => b.role !== "deny" && /^[1-9]$/.test(b.hint))
    .sort((a, b) => a.hint.localeCompare(b.hint));
  let others = 0;
  const card: KeymapRow[] = answers.map((b) => ({
    id: b.role === "once" ? "allow-once" : others++ === 0 ? "allow-other" : `allow-other-${b.hint}`,
    group: "Approvals",
    action: b.label,
    keys: [b.hint],
  }));
  const deny = buttons.find((b) => b.role === "deny");
  if (deny) card.push({ id: "deny", group: "Approvals", action: deny.label, keys: escKeys });
  const rest = rows.filter((r) => r.group !== "Approvals");
  return [...rest.slice(0, at), ...card, ...rest.slice(at)];
}

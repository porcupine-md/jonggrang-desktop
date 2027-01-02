// The contract between the shell (src/shell) and the screens: what the shell
// gives a screen, and the items a screen can ask the shell to open.
// Screens import this file, src/store and src/ui; never src/shell.
import type { Store } from "../store";

/** Full views (desktop tabs, mobile tab roots). */
export type ViewId = "inbox" | "activity" | "board" | "files" | "memory" | "machines";

/** Something the shell can open: a full view, an agent/shell pane, a machine or project page. */
export type NavItem =
  | { kind: "view"; view: ViewId; project?: string | null }
  | { kind: "agent"; name: string; pane?: string | null; project?: string | null; machine?: string | null }
  | { kind: "machine"; name: string }
  | { kind: "project"; name: string; machine?: string | null };

/** How to open an item (desktop; tablet and mobile always replace / push). */
export type OpenMode = "preview" | "pin" | "tab" | "split";

/** Layout class from the window width (docs/design/README.md §2). */
export type LayoutClass = "mobile" | "tablet" | "desktop";

/** What the shell offers screens. */
export interface ShellApi {
  /** Opens `item`: a tab on desktop, the one main view on tablet, a pushed page on mobile. */
  open(item: NavItem, mode?: OpenMode): void;
  /** Goes back (selection history on desktop/tablet, pops the stack on mobile). */
  back(): void;
  /** The current layout class (reactive). */
  layout(): LayoutClass;
  /** Shows `item` in the inspector without opening it (Space quick-look, Board row). */
  inspect(item: NavItem | null): void;
  /** Opens the command palette (Cmd/Ctrl+K). */
  openPalette(): void;
  /** Opens the settings sheet. Set only where the screen must draw the settings button
   * itself (the mobile Machines root puts it beside its large title); else the shell does. */
  openSettings?(): void;
}

/** Props of every screen entry component. */
export interface ScreenProps {
  store: Store;
  shell: ShellApi;
  /** The item this screen shows (its view, agent, machine or project). */
  item: NavItem;
}

/** A stable key for an item (tab identity, history, tests). */
export function itemKey(item: NavItem): string {
  switch (item.kind) {
    case "view":
      return item.project ? `view:${item.view}:${item.project}` : `view:${item.view}`;
    case "agent":
      return `agent:${item.machine ?? ""}:${item.project ?? ""}:${item.name}`;
    case "machine":
      return `machine:${item.name}`;
    case "project":
      return `project:${item.machine ?? ""}:${item.name}`;
  }
}

const VIEW_LABELS: Record<ViewId, string> = {
  inbox: "Inbox",
  activity: "Activity",
  board: "Board",
  files: "Files",
  memory: "Memory",
  machines: "Machines",
};

export const VIEW_GLYPHS: Record<ViewId, string> = {
  inbox: "●",
  activity: "⟳",
  board: "▦",
  files: "▤",
  memory: "◆",
  machines: "⌂",
};

/** A short label for an item (tab label, breadcrumb tail). */
export function itemLabel(item: NavItem): string {
  switch (item.kind) {
    case "view":
      return item.project ? `${VIEW_LABELS[item.view]} · ${item.project}` : VIEW_LABELS[item.view];
    case "agent":
    case "machine":
    case "project":
      return item.name;
  }
}

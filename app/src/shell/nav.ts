// Desktop/tablet navigation state: open tabs (each one item or an app-side
// split of several), the active tab, selection history, panel toggles and
// the palette. Pure signals: no store, no UI (tested in shell.test.tsx).
//
// Tabs and splits are app-side state, not candi tabs (screens.md §1.4-1.5).
import { batch, computed, signal } from "nsh";
import { itemKey, type NavItem, type OpenMode } from "../screens";

export interface TabState {
  id: string;
  /** One item, or the panes of a split (left to right / top to bottom). */
  items: NavItem[];
  axis: "horizontal" | "vertical";
  /** Index of the focused split. */
  focus: number;
  /** A preview tab (single click) is replaced by the next single click. */
  pinned: boolean;
}

export const MAX_SPLITS = 4;

let nextId = 1;
const newTab = (item: NavItem, pinned: boolean): TabState => ({
  id: `tab${nextId++}`,
  items: [item],
  axis: "horizontal",
  focus: 0,
  pinned,
});

export type Nav = ReturnType<typeof createNav>;

export function createNav(initial: NavItem) {
  const first = newTab(initial, true);
  const tabs = signal<TabState[]>([first]);
  const active = signal(first.id);
  const backStack = signal<NavItem[]>([]);
  const forwardStack = signal<NavItem[]>([]);
  const sidebarOpen = signal(true);
  const inspectorOpen = signal(false);
  const paletteOpen = signal(false);
  /** Quick-look item for the inspector (overrides the selection). */
  const inspected = signal<NavItem | null>(null);

  const activeTab = computed(() => tabs().find((t) => t.id === active()) ?? tabs()[0] ?? null);
  /** The focused item: the active tab's focused split. */
  const selection = computed<NavItem | null>(() => {
    const t = activeTab();
    return t ? t.items[Math.min(t.focus, t.items.length - 1)] ?? null : null;
  });

  const update = (id: string, fn: (t: TabState) => TabState) => tabs.set(tabs().map((t) => (t.id === id ? fn(t) : t)));

  /** Shows `item` without touching history. */
  function show(item: NavItem, mode: OpenMode): void {
    const key = itemKey(item);
    const cur = activeTab();
    if (mode === "split" && cur) {
      if (cur.items.some((i) => itemKey(i) === key)) return;
      if (cur.items.length >= MAX_SPLITS) return;
      update(cur.id, (t) => ({ ...t, items: [...t.items, item], focus: t.items.length, pinned: true }));
      return;
    }
    // Already open on its own: select it.
    const existing = tabs().find((t) => t.items.some((i) => itemKey(i) === key));
    if (existing && mode !== "tab") {
      const focus = existing.items.findIndex((i) => itemKey(i) === key);
      batch(() => {
        update(existing.id, (t) => ({ ...t, focus, pinned: t.pinned || mode === "pin" }));
        active.set(existing.id);
      });
      return;
    }
    if (cur && !cur.pinned && mode === "preview" && cur.items.length === 1) {
      update(cur.id, (t) => ({ ...t, items: [item], focus: 0 }));
      return;
    }
    const t = newTab(item, mode !== "preview");
    batch(() => {
      tabs.set([...tabs(), t]);
      active.set(t.id);
    });
  }

  function open(item: NavItem, mode: OpenMode = "preview"): void {
    const before = selection();
    if (before && itemKey(before) === itemKey(item) && mode !== "tab" && mode !== "split") return;
    batch(() => {
      if (before) backStack.set([...backStack(), before].slice(-100));
      forwardStack.set([]);
      show(item, mode);
    });
  }

  function back(): void {
    const stack = backStack();
    if (!stack.length) return;
    const item = stack[stack.length - 1];
    const cur = selection();
    batch(() => {
      backStack.set(stack.slice(0, -1));
      if (cur) forwardStack.set([...forwardStack(), cur]);
      show(item, "preview");
    });
  }

  function forward(): void {
    const stack = forwardStack();
    if (!stack.length) return;
    const item = stack[stack.length - 1];
    const cur = selection();
    batch(() => {
      forwardStack.set(stack.slice(0, -1));
      if (cur) backStack.set([...backStack(), cur]);
      show(item, "preview");
    });
  }

  function closeTab(id: string = active()): void {
    const list = tabs();
    const i = list.findIndex((t) => t.id === id);
    if (i < 0 || list.length === 1) return; // the last tab stays
    const rest = list.filter((t) => t.id !== id);
    batch(() => {
      tabs.set(rest);
      if (active() === id) active.set(rest[Math.min(i, rest.length - 1)].id);
    });
  }

  function closeSplit(): void {
    const t = activeTab();
    if (!t || t.items.length < 2) return;
    update(t.id, (x) => {
      const items = x.items.filter((_, i) => i !== x.focus);
      return { ...x, items, focus: Math.min(x.focus, items.length - 1) };
    });
  }

  function focusSplit(delta: number): void {
    const t = activeTab();
    if (!t || t.items.length < 2) return;
    update(t.id, (x) => ({ ...x, focus: (x.focus + delta + x.items.length) % x.items.length }));
  }

  function setAxis(axis: TabState["axis"]): void {
    const t = activeTab();
    if (t) update(t.id, (x) => ({ ...x, axis }));
  }

  function selectTab(index: number): void {
    const t = tabs()[index];
    if (t) active.set(t.id);
  }

  function cycleTab(delta: number): void {
    const list = tabs();
    const i = list.findIndex((t) => t.id === active());
    active.set(list[(i + delta + list.length) % list.length].id);
  }

  return {
    tabs,
    active,
    activeTab,
    selection,
    sidebarOpen,
    inspectorOpen,
    paletteOpen,
    inspected,
    canGoBack: computed(() => backStack().length > 0),
    canGoForward: computed(() => forwardStack().length > 0),
    open,
    back,
    forward,
    closeTab,
    closeSplit,
    focusSplit,
    setAxis,
    selectTab,
    cycleTab,
    pin: (id: string = active()) => update(id, (t) => ({ ...t, pinned: true })),
    focusIndex: (i: number) => {
      const t = activeTab();
      if (t) update(t.id, (x) => ({ ...x, focus: i }));
    },
    toggleSidebar: () => sidebarOpen.set(!sidebarOpen()),
    toggleInspector: () => inspectorOpen.set(!inspectorOpen()),
  };
}

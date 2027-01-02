// Desktop/tablet navigation state: open tabs (each one item or an app-side
// split of several), the active tab, selection history, panel toggles and
// the palette. Pure signals: no store, no UI (tested in shell.test.tsx).
//
// Tabs and splits are app-side state, not candi tabs (screens.md §1.4-1.5),
// except host tabs: a tab with `host` mirrors that candi tab's split tree
// (layout_get, 0.48); its items follow the host's panes in tree order.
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
  /** A host tab mirror: the candi tab id whose split tree this tab draws. */
  host?: string | null;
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

/**
 * How nav shows an item: the screens' modes, plus `replace` (v4 desktop: one view at a time, no
 * tab chips; the active tab's content becomes the item, so opens do not pile up hidden tabs).
 */
export type NavMode = OpenMode | "replace";

export function createNav(initial: NavItem) {
  const first = newTab(initial, true);
  const tabs = signal<TabState[]>([first]);
  const active = signal(first.id);
  const backStack = signal<NavItem[]>([]);
  const forwardStack = signal<NavItem[]>([]);
  const sidebarOpen = signal(true);
  const inspectorOpen = signal(false);
  /** Quick-look item for the inspector (overrides the selection). */
  const inspected = signal<NavItem | null>(null);

  const activeTab = computed(() => tabs().find((t) => t.id === active()) ?? tabs()[0] ?? null);
  /** The focused item: the active tab's focused split. */
  const selection = computed<NavItem | null>(() => {
    const t = activeTab();
    return t ? t.items[Math.min(t.focus, t.items.length - 1)] ?? null : null;
  });

  /** Back / Forward show their item the way opens do: in place when the shell replaces. */
  let replacesWhen: () => boolean = () => false;
  const backMode = (): NavMode => (replacesWhen() ? "replace" : "preview");
  const update = (id: string, fn: (t: TabState) => TabState) => tabs.set(tabs().map((t) => (t.id === id ? fn(t) : t)));

  /** Shows `item` without touching history. */
  function show(item: NavItem, mode: NavMode): void {
    const key = itemKey(item);
    const cur = activeTab();
    if (mode === "replace" && cur && !cur.host) {
      // Already in the active tab's split: focus it there; else the tab shows only the item.
      const inSplit = cur.items.findIndex((i) => itemKey(i) === key);
      if (inSplit >= 0) update(cur.id, (t) => ({ ...t, focus: inSplit }));
      else update(cur.id, (t) => ({ ...t, items: [item], focus: 0, pinned: true }));
      return;
    }
    if (mode === "split" && cur && !cur.host) {
      if (cur.items.some((i) => itemKey(i) === key)) return;
      if (cur.items.length >= MAX_SPLITS) return;
      update(cur.id, (t) => ({ ...t, items: [...t.items, item], focus: t.items.length, pinned: true }));
      return;
    }
    // Already open on its own: select it.
    const existing = tabs().find((t) => !t.host && t.items.some((i) => itemKey(i) === key));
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

  function open(item: NavItem, mode: NavMode = "preview"): void {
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
      show(item, backMode());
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
      show(item, backMode());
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

  /** Shows the mirror of host tab `host` (made on first open). */
  function openHost(host: string, items: NavItem[] = [], focus = 0): void {
    const existing = tabs().find((t) => t.host === host);
    if (existing) {
      batch(() => {
        if (items.length) syncHost(host, items, focus);
        active.set(existing.id);
      });
      return;
    }
    const t: TabState = { ...newTab(items[0] ?? { kind: "view", view: "machines" }, true), items, focus: Math.max(0, focus), host };
    batch(() => {
      tabs.set([...tabs(), t]);
      active.set(t.id);
    });
  }

  /** The host's panes changed: the mirror's items follow (focus kept by key when it can). */
  function syncHost(host: string, items: NavItem[], focus?: number): void {
    const t = tabs().find((x) => x.host === host);
    if (!t) return;
    const same = t.items.length === items.length && t.items.every((i, n) => itemKey(i) === itemKey(items[n]));
    const keep = t.items[t.focus] ? items.findIndex((i) => itemKey(i) === itemKey(t.items[t.focus])) : -1;
    const nextFocus = focus ?? (keep >= 0 ? keep : 0);
    if (same && nextFocus === t.focus) return;
    update(t.id, (x) => ({ ...x, items, focus: Math.max(0, Math.min(nextFocus, items.length - 1)) }));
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
    /** The app's own tabs (not host mirrors), in order. */
    appTabs: computed(() => tabs().filter((t) => !t.host)),
    /** The host tab id the active tab mirrors, if any. */
    activeHost: computed(() => activeTab()?.host ?? null),
    openHost,
    syncHost,
    active,
    activeTab,
    selection,
    sidebarOpen,
    inspectorOpen,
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
    /** v4 desktop: Back/Forward replace the view in place while `when()` holds (the shell passes
     * its layout test; read at each Back/Forward, so no effect has to copy it into a signal). */
    setReplaces: (when: () => boolean) => {
      replacesWhen = when;
    },
    toggleSidebar: () => sidebarOpen.set(!sidebarOpen()),
    toggleInspector: () => inspectorOpen.set(!inspectorOpen()),
  };
}

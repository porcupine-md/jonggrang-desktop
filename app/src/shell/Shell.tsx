// The navigation shell: picks the layout from the window width (§2) and
// wires navigation, the application menu (shortcuts), the palette and the
// inspector. Desktop >= 1024, tablet 640-1023, mobile < 640.
import { computed, effect, signal, untracked, View, windowSize } from "nsh";
import { currentWindow, Menu, type WindowRef } from "nsh/desktop";
import type { Store } from "../store";
import { itemKey, Overlays, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { activityFeed } from "../screens/activity";
import { overlays, type PaletteCommand } from "../screens/overlays";
import { DesktopBody, MainArea, OverlayPanel, selectedKey, ShellToolbar, StatusBar } from "./Desktop";
import { InspectorPanel } from "./InspectorPanel";
import { buildMenu, isMac, SHORTCUTS, type MenuCommands } from "./menu";
import { createMobileNav, MobileShell } from "./Mobile";
import { createNav } from "./nav";
import { Sidebar } from "./Sidebar";
import { AppToasts, ErrorToasts } from "./Toasts";
import { agentEntries, INSPECTOR_DOCK_MIN, layoutFor, needsYou, currentProjectName } from "./status";

export interface ShellProps {
  store: Store;
}

export function Shell(props: ShellProps) {
  const store = props.store;
  // The Activity feed follows the store from the start, so it covers every
  // event since connect (and drives the sidebar's Activity unread dot).
  activityFeed(store);
  // The live width, in both directions. On the desktops the window's own
  // content area wins when it is narrower than the laid-out surface: content
  // wider than the window (a desktop layout's sidebar + tabs) must not keep
  // the surface, and so the layout, from shrinking with the window.
  let win: WindowRef | null = null;
  try {
    win = currentWindow();
  } catch {
    win = null;
  }
  const width = computed(() => {
    const surface = windowSize().width;
    const content = win?.state()?.contentBounds.size.width ?? 0;
    return content > 0 ? Math.min(surface, content) : surface;
  });
  const layout = computed(() => layoutFor(width()));
  const docked = computed(() => width() >= INSPECTOR_DOCK_MIN);

  // No machine connected: start on Machines (desktop tab and phone tab).
  const startOnMachines = !store.online();
  const nav = createNav(startOnMachines ? { kind: "view", view: "machines" } : { kind: "view", view: "inbox" });
  const mobile = createMobileNav(startOnMachines ? "machines" : "inbox");
  /** Tablet: the sidebar is an overlay, closed by default. */
  const tabletSidebar = signal(false);
  /** The next palette choice opens as a split on this axis (toolbar ⊟, Split Right/Down). */
  const splitNext = signal<null | "horizontal" | "vertical">(null);
  // The palette runs its choice right after closing: drop a pending split once
  // that has happened (a cancelled Split Right must not split the next open).
  effect(() => {
    if (overlays.current() === null && splitNext() !== null) void Promise.resolve().then(() => splitNext.set(null));
  });

  // Switching layouts keeps what is shown: the phone opens the desktop's
  // selection in its tab, the desktop/tablet opens the phone's top page.
  let lastLayout = untracked(layout);
  effect(() => {
    const next = layout();
    const prev = lastLayout;
    if (next === prev) return;
    lastLayout = next;
    untracked(() => {
      tabletSidebar.set(false);
      if (next === "mobile") {
        const sel = nav.selection();
        const routes = mobile.stacks[mobile.tab()].routes();
        const top = routes[routes.length - 1];
        if (sel && (!top || itemKey(top) !== itemKey(sel))) mobile.open(sel);
      } else if (prev === "mobile") {
        const routes = mobile.stacks[mobile.tab()].routes();
        const top = routes[routes.length - 1];
        if (top) nav.open(top, "pin");
      }
    });
  });

  const shell: ShellApi = {
    open(item: NavItem, mode?: OpenMode) {
      const axis = splitNext();
      if (axis && layout() === "desktop") {
        splitNext.set(null);
        nav.setAxis(axis);
        return nav.open(item, "split");
      }
      if (layout() === "mobile") return mobile.open(item);
      if (layout() === "tablet") {
        tabletSidebar.set(false);
        return nav.open(item, "preview");
      }
      nav.open(item, mode);
    },
    back: () => (layout() === "mobile" ? mobile.back() : nav.back()),
    layout,
    inspect: (item) => {
      nav.inspected.set(item);
      if (item) nav.inspectorOpen.set(true);
    },
    openPalette: () => {
      splitNext.set(null);
      overlays.openPalette();
    },
  };

  /** Split the current tab: the palette picks what goes in the new split. */
  const split = (axis: "horizontal" | "vertical") => {
    overlays.openPalette();
    splitNext.set(axis);
  };

  const toggleSidebar = () => (layout() === "tablet" ? tabletSidebar.set(!tabletSidebar()) : nav.toggleSidebar());

  const selectedAgent = () => {
    const s = nav.selection();
    return s?.kind === "agent" ? s : null;
  };
  const cmds = (): MenuCommands => {
    const agent = selectedAgent();
    const task = agent ? store.tasks().find((t) => t.assignee === agent.name && t.status === "approval") : undefined;
    const pane = agent?.pane ?? null;
    return {
      palette: shell.openPalette,
      goToAgent: () => {
        splitNext.set(null);
        overlays.openGoToAgent();
      },
      shortcuts: overlays.openShortcuts,
      showView: (view) => shell.open({ kind: "view", view }, "pin"),
      toggleSidebar,
      toggleInspector: nav.toggleInspector,
      sidebarShown: () => (layout() === "tablet" ? tabletSidebar() : nav.sidebarOpen()),
      inspectorShown: nav.inspectorOpen,
      splitRight: () => split("horizontal"),
      splitDown: () => split("vertical"),
      closeTab: () => nav.closeTab(),
      closeSplit: nav.closeSplit,
      canSplit: () => layout() === "desktop" && nav.selection() !== null,
      hasSplit: () => (nav.activeTab()?.items.length ?? 0) > 1,
      back: shell.back,
      forward: nav.forward,
      canGoBack: nav.canGoBack,
      canGoForward: nav.canGoForward,
      nextTab: () => nav.cycleTab(1),
      prevTab: () => nav.cycleTab(-1),
      selectTab: nav.selectTab,
      tabCount: () => nav.tabs().length,
      nextSplit: () => nav.focusSplit(1),
      prevSplit: () => nav.focusSplit(-1),
      nextNeeding: () => {
        const a = agentEntries(store).find((x) => needsYou(x.status));
        if (a) shell.open({ kind: "agent", name: a.name, pane: a.pane?.id ?? null, project: currentProjectName(store), machine: store.conn().machine }, "pin");
      },
      machines: () => store.machines().map((m) => m.name),
      openMachine: (name) => shell.open({ kind: "machine", name }, "pin"),
      approve: task && store.canAct() ? () => void store.reviewApprove(task.id).catch(() => {}) : null,
      interrupt: pane && store.canAct() ? () => void store.paneKeys(pane, ["esc"]).catch(() => {}) : null,
    };
  };

  // The application menu carries every platform shortcut (§4.3, §5.9).
  effect(() => {
    const items = buildMenu(cmds());
    try {
      Menu.setApplicationMenu(items);
    } catch {
      // No application menu on this platform (phones): the UI still works.
    }
  });
  const popupMenu = () => void Menu.popup(buildMenu(cmds())).catch(() => {});

  const paletteCommands = (): PaletteCommand[] => [
    { id: "sidebar", label: "Toggle Sidebar", shortcut: SHORTCUTS.toggleSidebar(), run: toggleSidebar },
    { id: "inspector", label: "Toggle Inspector", shortcut: SHORTCUTS.toggleInspector(), run: nav.toggleInspector },
  ];

  const inspectorItem = () => nav.inspected() ?? nav.selection();
  const sidebar = (testID: string) => (
    <Sidebar testID={testID} store={store} shell={shell} selected={selectedKey(nav)} open={(item, mode) => shell.open(item, mode)} class="flex-1" />
  );
  const toolbar = (tablet: boolean) => (
    <ShellToolbar
      store={store}
      nav={nav}
      shell={shell}
      tablet={tablet}
      onMenu={!isMac() && !tablet ? popupMenu : undefined}
      windowControls={isMac()}
      onToggleSidebar={toggleSidebar}
      onToggleInspector={nav.toggleInspector}
      inspectorShown={nav.inspectorOpen()}
      onSplit={() => split("horizontal")}
    />
  );

  return (
    <View testID="shell" class="flex-1 flex-col bg-background">
      <If when={layout() === "desktop"}>
        <View testID="desktop" class="flex-1 flex-col">
          {toolbar(false)}
          <DesktopBody
            store={store}
            nav={nav}
            shell={shell}
            sidebar={sidebar("sidebar")}
            inspector={<InspectorPanel store={store} item={inspectorItem()} />}
            inspectorDocked={docked()}
          />
          <StatusBar store={store} shell={shell} />
          <If when={nav.inspectorOpen() && !docked()}>
            <OverlayPanel side="right" testID="inspector-overlay" onClose={() => nav.inspectorOpen.set(false)}>
              <InspectorPanel store={store} item={inspectorItem()} />
            </OverlayPanel>
          </If>
        </View>
      </If>

      <If when={layout() === "tablet"}>
        <View testID="tablet" class="flex-1 flex-col">
          {toolbar(true)}
          <MainArea store={store} nav={nav} shell={shell} single />
          <StatusBar store={store} shell={shell} />
          <If when={tabletSidebar()}>
            <OverlayPanel side="left" testID="sidebar-overlay" onClose={() => tabletSidebar.set(false)}>
              {sidebar("sidebar")}
            </OverlayPanel>
          </If>
          <If when={nav.inspectorOpen()}>
            <OverlayPanel side="right" testID="inspector-overlay" onClose={() => nav.inspectorOpen.set(false)}>
              <InspectorPanel store={store} item={inspectorItem()} />
            </OverlayPanel>
          </If>
        </View>
      </If>

      <If when={layout() === "mobile"}>
        <MobileShell store={store} shell={shell} nav={mobile} />
      </If>

      <AppToasts store={store} shell={shell} />
      <ErrorToasts store={store} shell={shell} />
      <Overlays store={store} shell={shell} menu={() => buildMenu(cmds())} commands={paletteCommands} />
    </View>
  );
}

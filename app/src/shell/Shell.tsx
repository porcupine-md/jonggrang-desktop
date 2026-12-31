// The navigation shell: picks the layout from the window width (§2) and
// wires navigation, the application menu (shortcuts), the palette and the
// inspector. Desktop >= 1024, tablet 640-1023, mobile < 640.
import { computed, effect, signal, View, windowSize } from "nsh";
import { Menu } from "nsh/desktop";
import type { Store } from "../store";
import { Overlays, type NavItem, type OpenMode, type ShellApi } from "../screens";
import { DesktopBody, MainArea, OverlayPanel, selectedKey, ShellToolbar } from "./Desktop";
import { InspectorPanel } from "./InspectorPanel";
import { buildMenu, isMac, SHORTCUTS, shortcutLabel, type MenuCommands } from "./menu";
import { createMobileNav, MobileShell } from "./Mobile";
import { createNav } from "./nav";
import { Palette } from "./Palette";
import { Sidebar } from "./Sidebar";
import { AppToasts } from "./Toasts";
import { agentEntries, INSPECTOR_DOCK_MIN, layoutFor, needsYou, currentProjectName } from "./status";

export interface ShellProps {
  store: Store;
}

export function Shell(props: ShellProps) {
  const store = props.store;
  const layout = computed(() => layoutFor(windowSize().width));
  const docked = computed(() => windowSize().width >= INSPECTOR_DOCK_MIN);

  // No machine connected: start on Machines (desktop tab and phone tab).
  const startOnMachines = !store.online();
  const nav = createNav(startOnMachines ? { kind: "view", view: "machines" } : { kind: "view", view: "inbox" });
  const mobile = createMobileNav(startOnMachines ? "machines" : "inbox");
  /** Tablet: the sidebar is an overlay, closed by default. */
  const tabletSidebar = signal(false);
  /** The next palette choice opens as a split (toolbar ⊟, Split Right/Down). */
  const splitNext = signal<null | "horizontal" | "vertical">(null);

  const shell: ShellApi = {
    open(item: NavItem, mode?: OpenMode) {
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
      nav.paletteOpen.set(true);
    },
  };

  const openFromPalette = (item: NavItem) => {
    const axis = splitNext();
    splitNext.set(null);
    if (axis && layout() === "desktop") {
      nav.setAxis(axis);
      nav.open(item, "split");
    } else shell.open(item, "pin");
  };
  const split = (axis: "horizontal" | "vertical") => {
    splitNext.set(axis);
    nav.paletteOpen.set(true);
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

  const paletteCommands = () => [
    { id: "sidebar", label: "Toggle Sidebar", hint: shortcutLabel(SHORTCUTS.toggleSidebar()), run: toggleSidebar },
    { id: "inspector", label: "Toggle Inspector", hint: shortcutLabel(SHORTCUTS.toggleInspector()), run: nav.toggleInspector },
    { id: "split-right", label: "Split Right", hint: shortcutLabel(SHORTCUTS.splitRight()), run: () => split("horizontal") },
    { id: "split-down", label: "Split Down", hint: shortcutLabel(SHORTCUTS.splitDown()), run: () => split("vertical") },
  ];

  const inspectorItem = () => nav.inspected() ?? nav.selection();
  const sidebar = (testID: string) => (
    <Sidebar testID={testID} store={store} selected={selectedKey(nav)} open={(item, mode) => shell.open(item, mode)} class="flex-1" />
  );
  const toolbar = (tablet: boolean) => (
    <ShellToolbar
      store={store}
      nav={nav}
      shell={shell}
      tablet={tablet}
      onMenu={!isMac() && !tablet ? popupMenu : undefined}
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

      <If when={nav.paletteOpen()}>
        <Palette
          store={store}
          open={openFromPalette}
          commands={paletteCommands()}
          onClose={() => nav.paletteOpen.set(false)}
        />
      </If>
      <AppToasts store={store} shell={shell} />
      <Overlays store={store} shell={shell} />
    </View>
  );
}

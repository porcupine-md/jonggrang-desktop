// The navigation shell: picks the layout from the window width (§2) and
// wires navigation, the application menu (shortcuts), the palette and the
// inspector. Desktop >= 1024, tablet 640-1023, mobile < 640.
import { computed, effect, signal, untracked, View, windowSize } from "nsh";
import { currentWindow, Menu, type WindowRef } from "nsh/desktop";
import type { Store } from "../store";
import { itemKey, Overlays, type NavItem, type OpenMode } from "../screens";
import { activityFeed } from "../screens/activity";
import { overlays, type PaletteCommand } from "../screens/overlays";
import { openTaskDrawer, TaskDrawerHost, type DrawerTab } from "../screens/drawer";
import type { PaneHostApi } from "../screens/panes";
import { FirstRun } from "../screens/firstrun";
import { setInboxTaskOpener } from "../screens/inbox";
import { DesktopBody, MainArea, OverlayPanel, selectedKey, ShellToolbar, StatusBar } from "./Desktop";
import { InspectorPanel } from "./InspectorPanel";
import { buildMenu, isMac, keymap, requestComposerFocus, SHORTCUTS, type MenuCommands } from "./menu";
import { createMobileNav, MobileShell } from "./Mobile";
import { createNav, type Nav } from "./nav";
import { knownSpaces, Sidebar, sortAgentViews } from "./Sidebar";
import { AppToasts, ErrorToasts } from "./Toasts";
import { INSPECTOR_DOCK_MIN, layoutFor, currentProjectName } from "./status";

export interface ShellProps {
  store: Store;
  /** Test entries only: receives the desktop nav (e.g. to open a host split). */
  onNav?(nav: Nav): void;
}

/**
 * v4 desktop: whether a project has been entered (First run's Open app, or a connection that
 * existed when the shell started). Until then the desktop shows First run, with no sidebar
 * (§3.6). It goes back to false when the connection is dropped (no machine). Exported for
 * test entries that connect the mock directly.
 */
export const shellEntered = signal(false);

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
  /** v4 desktop shows one view at a time: opens replace the current one (no tab chips). */
  const single = () => layout() === "desktop";
  const docked = computed(() => width() >= INSPECTOR_DOCK_MIN);

  // No machine connected: start on Machines (desktop tab and phone tab).
  const startOnMachines = !store.online();
  const nav = createNav(startOnMachines ? { kind: "view", view: "machines" } : { kind: "view", view: "inbox" });
  if (store.conn().machine !== null) shellEntered.set(true);
  // The inbox's Open review / Gate log open the task drawer (§3.4), not the inspector.
  setInboxTaskOpener(openTaskDrawer);
  // Dropping the connection (no machine at all) routes the desktop back to First run.
  effect(() => {
    if (store.conn().machine === null && untracked(shellEntered)) shellEntered.set(false);
  });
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

  const shell: PaneHostApi = {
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
      nav.open(item, mode === "split" ? "split" : "replace");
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
    // The agent workspace's task chip, Diff ↗ and rail open the task drawer (§3.4) on
    // desktop, the only layout that mounts it; elsewhere the inspector shows the agent.
    openTask: (id, opts) => {
      if (layout() === "desktop") openTaskDrawer(id, { tab: opts?.tab as DrawerTab | undefined, file: opts?.file });
      else shell.inspect(nav.selection());
    },
  };
  props.onNav?.(nav);

  effect(() => nav.replaces.set(single()));
  // Notifications skip the agent the user is looking at (v4 store).
  effect(() => {
    const sel = nav.selection();
    const name = layout() !== "mobile" && sel?.kind === "agent" ? sel.name : null;
    untracked(() => store.setFocusedAgent(name));
  });

  // ---------------------------------------------------------------- agents (§4)
  /** Agent rows in sidebar order. */
  const agentList = () => sortAgentViews(store.liveAgentViews());
  const agentItem = (name: string, pane: string | null): NavItem => ({ kind: "agent", name, pane, project: currentProjectName(store), machine: store.conn().machine });
  /** The last agent the user looked at (⌘2). */
  let lastAgent: string | null = null;
  effect(() => {
    const sel = nav.selection();
    if (sel?.kind === "agent") lastAgent = sel.name;
  });
  const openAgentAt = (index: number) => {
    const a = agentList()[index];
    if (a) shell.open(agentItem(a.name, a.pane));
  };
  const showAgents = () => {
    const list = agentList();
    const a = list.find((x) => x.name === lastAgent) ?? list[0];
    if (a) shell.open(agentItem(a.name, a.pane));
  };
  const cycleAgent = (delta: number) => {
    const list = agentList();
    if (list.length === 0) return;
    const sel = nav.selection();
    const i = sel?.kind === "agent" ? list.findIndex((x) => x.name === sel.name) : -1;
    const next = i < 0 ? (delta > 0 ? 0 : list.length - 1) : (i + delta + list.length) % list.length;
    openAgentAt(next);
  };
  /** ⌥⌘A: the next needs-you item after the selected agent's, else the Inbox. */
  const nextNeedsYou = () => {
    const items = store.attentionIn("needs-you").filter((x) => x.agent);
    if (items.length === 0) return shell.open({ kind: "view", view: "inbox" });
    const sel = nav.selection();
    const at = sel?.kind === "agent" ? items.findIndex((x) => x.agent === sel.name) : -1;
    const item = items[(at + 1) % items.length];
    shell.open(agentItem(item.agent!, item.pane));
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
      showAgents,
      selectAgent: openAgentAt,
      agentCount: () => Math.min(6, agentList().length),
      cycleAgent,
      tabCount: () => (single() ? 1 : nav.tabs().length),
      nextSplit: () => nav.focusSplit(1),
      prevSplit: () => nav.focusSplit(-1),
      nextNeedsYou,
      focusComposer: requestComposerFocus,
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
  const sidebar = (testID: string, docked = false) => (
    <Sidebar
      testID={testID}
      store={store}
      shell={shell}
      selected={selectedKey(nav)}
      open={(item, mode) => shell.open(item, mode)}
      openAgents={showAgents}
      onToggleSidebar={docked ? toggleSidebar : undefined}
      onMenu={docked && !isMac() ? popupMenu : undefined}
      windowControls={docked && isMac()}
      class="flex-1"
    />
  );
  /** First run's Open app: scope the store to the project, enter the app on the Board. */
  const enter = (project: string | null, _machine: string) => {
    if (project && currentProjectName(store) !== project) void store.setProject(project).catch(() => {});
    shellEntered.set(true);
    nav.open({ kind: "view", view: "board" }, "replace");
  };
  /** Projects per recent machine for First run's Recent list (what the sidebar saw before). */
  const recentProjects = (machine: string) => (knownSpaces()[machine] ?? []).map((p) => p.name);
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
      <If when={layout() === "desktop" && !shellEntered()}>
        <View testID="desktop-firstrun" class="flex-1 flex-col">
          <FirstRun store={store} shell={shell} onOpen={enter} recentProjects={recentProjects} />
        </View>
      </If>

      <If when={layout() === "desktop" && shellEntered()}>
        <View testID="desktop" class="flex-1 flex-col">
          <DesktopBody
            store={store}
            nav={nav}
            shell={shell}
            sidebar={sidebar("sidebar", true)}
            inspector={<InspectorPanel store={store} item={inspectorItem()} />}
            inspectorDocked={docked()}
            overlay={<TaskDrawerHost store={store} shell={shell} />}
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
      <Overlays store={store} shell={shell} menu={() => buildMenu(cmds())} commands={paletteCommands} keymap={keymap} />
    </View>
  );
}

// The navigation shell: picks the layout from the window width (§2) and
// wires navigation, the application menu (shortcuts), the palette and the
// inspector. Desktop >= 1024, tablet 640-1023, mobile < 640.
import { computed, effect, keymap as keys, signal, untracked, View, windowSize } from "nsh";
import { currentWindow, Menu, type WindowRef } from "nsh/desktop";
import type { Store } from "../store";
import { itemKey, Overlays, type NavItem, type OpenMode } from "../screens";
import { activityFeed } from "../screens/activity";
import { overlays, type PaletteCommand } from "../screens/overlays";
import { openTaskDrawer, TaskDrawerHost, type DrawerTab } from "../screens/drawer";
import type { PaneHostApi } from "../screens/panes";
import { FirstRun, relaunchCheck, type LastOpened } from "../screens/firstrun";
import { machineKind } from "../screens/machines/model";
import { ActionButton, Banner, Label, Logo } from "../ui";
import { loadLastOpened, loadLastView, saveLastOpened, saveLastView } from "./lastOpened";
import { setInboxTaskOpener } from "../screens/inbox";
import { DesktopBody, MainArea, OverlayPanel, selectedKey, ShellToolbar, StatusBar } from "./Desktop";
import { InspectorPanel } from "./InspectorPanel";
import { buildMenu, isMac, keyFallbacks, keymap, requestComposerFocus, SHORTCUTS, type MenuCommands } from "./menu";
import { createMobileNav, MobileShell } from "./Mobile";
import { createNav, type Nav } from "./nav";
import { knownSpaces, Sidebar, sortAgentViews } from "./Sidebar";
import { AppToastBand, AppToastStack, createAppToasts, ErrorToasts } from "./Toasts";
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

/** Runs `fn` once the current effect run is over (effects that must write a signal use it). */
const afterRun = (fn: () => void) => void Promise.resolve().then(fn);

/** A popup menu that closed sooner than this (ms) never showed: ≡ opens Settings instead. */
export const POPUP_DEAD_MS = 150;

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
  // Already connected when the shell starts (a dev reload, BB-29): back to the last view shown,
  // unless the user has moved on meanwhile. A cold launch goes through relaunch → Board instead.
  if (shellEntered() && !startOnMachines) {
    const start = nav.selection();
    void loadLastView().then((v) => {
      if (v && untracked(nav.selection) === start) nav.open({ kind: "view", view: v }, "replace");
    });
  }
  // The inbox's Open review / Gate log open the task drawer (§3.4), not the inspector.
  setInboxTaskOpener(openTaskDrawer);
  // Dropping the connection (no machine at all) routes the desktop back to First run.
  // (Written after the run: a signal write inside an effect re-runs the graph from inside it.)
  effect(() => {
    if (store.conn().machine === null && untracked(shellEntered)) afterRun(() => store.conn().machine === null && shellEntered.set(false));
  });

  // ------------------------------------------------ relaunch (skip First run when the last project is fine)
  /** The last project being reopened silently (the "Connecting to…" splash shows meanwhile). */
  const relaunching = signal<LastOpened | null>(null);
  /** Why the relaunch gave up: First run shows it over that machine's checks. */
  const relaunchFailed = signal<{ machine: string; reason: string } | null>(null);
  /** First run asked for from the app ("Connect another machine"): starts on the connected machine. */
  const firstRunMachine = signal<string | null>(null);
  const machinesSettled = signal(false);
  const relaunchTimedOut = signal(false);
  const timers: ReturnType<typeof setTimeout>[] = [];
  let relaunchDialled = false;
  const startRelaunch = (last: LastOpened) => {
    if (shellEntered() || store.conn().machine !== null) return;
    relaunchDialled = false;
    relaunching.set(last);
    timers.push(setTimeout(() => machinesSettled.set(true), 3000));
    timers.push(setTimeout(() => relaunchTimedOut.set(true), 15000));
  };
  const endRelaunch = () => {
    for (const t of timers.splice(0)) clearTimeout(t);
    relaunching.set(null);
  };
  /** Give up: First run, with the reason, on that machine's checks (the failing step visible). */
  const failRelaunch = (last: LastOpened, reason: string) => {
    relaunchFailed.set({ machine: last.machine, reason });
    endRelaunch();
  };
  /** Storage is being read: neither First run (it would dial This computer) nor the splash yet. */
  const booting = signal(!shellEntered());
  if (booting())
    void loadLastOpened().then((last) => {
      if (last) startRelaunch(last);
      booting.set(false);
    });
  // Dial the last machine as soon as it is in the saved list.
  effect(() => {
    const last = relaunching();
    if (!last || relaunchDialled) return;
    const m = store.machines().find((x) => x.name === last.machine);
    if (!m) return;
    relaunchDialled = true;
    untracked(() => {
      Promise.resolve(store.connectMachine(m, last.project)).catch((e) => failRelaunch(last, String(e instanceof Error ? e.message : e)));
    });
  });
  // The silent checks: reachable, jonggrang answered, the project is still there.
  effect(() => {
    const last = relaunching();
    if (!last) return;
    const known = store.machines().some((x) => x.name === last.machine);
    const online = store.online() && store.conn().machine === last.machine;
    const v = relaunchCheck({
      last,
      conn: store.conn(),
      machineKnown: known ? true : machinesSettled() ? false : null,
      // An empty list right after connecting is "not listed yet" (a host with no projects times out, then First run explains).
      projects: online && store.projects().length > 0 ? store.projects() : null,
      timedOut: relaunchTimedOut(),
    });
    if (v.verdict === "open") untracked(() => {
      endRelaunch();
      enter(last.project, last.machine);
    });
    else if (v.verdict === "fail") untracked(() => failRelaunch(last, v.reason));
  });
  /** Cancel on the splash: First run now, on that machine. */
  const cancelRelaunch = () => {
    const last = relaunching();
    if (last) firstRunMachine.set(last.machine);
    endRelaunch();
  };
  /** "Connect another machine" (switcher, palette): First run over the connected machine's checks. */
  const connectAnother = () => {
    endRelaunch();
    relaunchFailed.set(null);
    firstRunMachine.set(store.conn().machine);
    shellEntered.set(false);
  };
  // The view shown, for a reload (BB-29). Storage, not a signal: nothing re-runs.
  effect(() => {
    const sel = nav.selection();
    if (shellEntered() && layout() === "desktop" && sel?.kind === "view") untracked(() => saveLastView(sel.view));
  });
  // Remember what is open for the next launch.
  effect(() => {
    if (!shellEntered() || !store.online()) return;
    const machine = store.conn().machine;
    const project = currentProjectName(store);
    if (machine && project) untracked(() => saveLastOpened({ machine, project }));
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

  nav.setReplaces(single);
  // Notifications skip the agent the user is looking at (v4 store).
  effect(() => {
    const sel = nav.selection();
    const name = layout() !== "mobile" && sel?.kind === "agent" ? sel.name : null;
    afterRun(() => store.setFocusedAgent(name));
  });

  // ---------------------------------------------------------------- agents (§4)
  /** Agent rows in sidebar order. */
  const agentList = () => sortAgentViews(store.liveAgentViews());
  const agentItem = (name: string, pane: string | null): NavItem => ({ kind: "agent", name, pane, project: currentProjectName(store), machine: store.conn().machine });
  /** The last agent the user looked at (⌘⇧A). */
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

  /** Settings (⌘,, the palette, ≡ without a menu): the Machines page, which carries Appearance on desktop. */
  const openSettings = () => shell.open({ kind: "view", view: "machines" }, "pin");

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
      splitAgent: () => {
        overlays.openSplitPicker(agent?.name ?? null);
        splitNext.set("horizontal");
      },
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
      agentCount: () => Math.min(SHORTCUTS.agentKeys, agentList().length),
      cycleAgent,
      tabCount: () => (single() ? 1 : nav.tabs().length),
      nextSplit: () => nav.focusSplit(1),
      prevSplit: () => nav.focusSplit(-1),
      nextNeedsYou,
      focusComposer: requestComposerFocus,
      machines: () => store.machines().map((m) => m.name),
      openMachine: (name) => shell.open({ kind: "machine", name }, "pin"),
      settings: openSettings,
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
  /**
   * ≡: the application menu as a popup. Where no menu can show (no menu support, or Xvfb with no
   * window manager, where the popup closes at once having shown nothing, BB-09) it opens Settings
   * instead, so the button is never dead. No one picks an item within POPUP_DEAD_MS.
   */
  const popupMenu = () => {
    const at = Date.now();
    let p: Promise<void>;
    try {
      p = Menu.popup(buildMenu(cmds()));
    } catch {
      return openSettings();
    }
    void p.then(
      () => {
        if (Date.now() - at < POPUP_DEAD_MS) openSettings();
      },
      () => openSettings(),
    );
  };
  // Linux: menu shortcuts GTK's accelerators miss (Ctrl+Shift+/), and the sheet's Ctrl+/ alias.
  // Bound while the shell renders, so they go away with it.
  try {
    keys.bind(keyFallbacks(() => buildMenu(cmds()), { shortcuts: () => overlays.openShortcuts(), settings: openSettings }), { when: "always" });
  } catch {
    // No keyboard shortcuts on this platform: the menu (or nothing) covers them.
  }

  const paletteCommands = (): PaletteCommand[] => [
    { id: "connect-another", label: "Connect Another Machine…", run: connectAnother },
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
      onConnectAnother={connectAnother}
      windowControls={docked && isMac()}
      class="flex-1"
    />
  );
  /** First run's Open app: scope the store to the project, enter the app on the Board. */
  function enter(project: string | null, _machine: string) {
    // `project` is a root (names repeat across folders), or a name when the host gave no path.
    if (project && store.projectRoot() !== project && currentProjectName(store) !== project) void store.setProject(project).catch(() => {});
    relaunchFailed.set(null);
    firstRunMachine.set(null);
    shellEntered.set(true);
    nav.open({ kind: "view", view: "board" }, "replace");
  }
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

  // Desktop / tablet: the views of the active tab (a needs-you toast they already show goes).
  const appToasts = createAppToasts({ store, shell, shown: () => (layout() === "mobile" ? [] : (nav.activeTab()?.items ?? [])) });

  return (
    <View testID="shell" class="flex-1 flex-col bg-background">
      <If when={layout() === "desktop" && !shellEntered() && relaunching()}>
        <View testID="desktop-connecting" class="flex-1 flex-col items-center justify-center gap-3 bg-background">
          <Logo size={32} />
          <Label testID="desktop-connecting-label" tone="strong" medium>{`Connecting to ${relaunching()?.machine ?? ""}…`}</Label>
          <Label size="sm" tone="muted">{relaunching()?.project ? `Reopening ${relaunching()!.project}` : "Checking the machine"}</Label>
          <ActionButton testID="desktop-connecting-cancel" label="Show the checks" kind="ghost" size="sm" onPress={cancelRelaunch} />
        </View>
      </If>
      <If when={layout() === "desktop" && !shellEntered() && !relaunching() && !booting()}>
        <View testID="desktop-firstrun" class="flex-1 flex-col">
          <FirstRun
            store={store}
            shell={shell}
            onOpen={enter}
            recentProjects={recentProjects}
            initialMachine={relaunchFailed()?.machine ?? firstRunMachine()}
            notice={relaunchFailed()?.reason ?? null}
            jonggrangPath={(m) => (machineKind(m) === "local" ? store.localJonggrangPath() : null)}
          />
        </View>
      </If>

      <If when={layout() === "desktop" && shellEntered()}>
        <View testID="desktop" class="flex-1 flex-col">
          <SessionBanner store={store} />
          <DesktopBody
            store={store}
            nav={nav}
            shell={shell}
            sidebar={sidebar("sidebar", true)}
            inspector={<InspectorPanel store={store} item={inspectorItem()} />}
            inspectorDocked={docked()}
            overlay={<TaskDrawerHost store={store} shell={shell} />}
            toastStack={<AppToastStack model={appToasts} placement="sidebar" />}
            toastBand={<AppToastBand model={appToasts} clearLeft />}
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
          <SessionBanner store={store} />
          <AppToastBand model={appToasts} />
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
        <SessionBanner store={store} />
        <MobileShell store={store} shell={shell} nav={mobile} />
      </If>

      <If when={layout() === "mobile"}>
        <AppToastStack model={appToasts} placement="mobile" />
      </If>
      <ErrorToasts store={store} shell={shell} />
      <Overlays store={store} shell={shell} menu={() => buildMenu(cmds())} commands={paletteCommands} keymap={keymap} />
    </View>
  );
}

/**
 * The open project runs in another candi session than the connection serves (pane_list covers one
 * session): while an ssh/local connection moves there, say so; when it cannot (iroh/lite) or the
 * move failed, say why, with Switch where it can be retried. Nothing for projects in this session.
 */
function SessionBanner(props: { store: Store }) {
  const store = props.store;
  const to = () => store.switching() ?? store.projectSession();
  const name = () => currentProjectName(store) ?? "This project";
  const message = () =>
    store.switching()
      ? "Switching the connection: its agents' panes are listed there."
      : store.canFollowSession()
        ? `The connection serves session ${store.session() ?? "?"}, so its agents' panes are not listed.`
        : `This connection serves session ${store.session() ?? "?"} and cannot move: its agents' panes are not listed here.`;
  return (
    <If when={store.online() && to()}>
      <View class="px-3 pt-2">
        <Banner
          testID="session-banner"
          tone="blue"
          title={store.switching() ? `Opening ${name()} in session ${to()}…` : `${name()} runs in session ${to()}`}
          message={message()}
          actions={
            <If when={!store.switching() && store.canFollowSession()}>
              <ActionButton testID="session-banner-switch" label="Switch" kind="neutral" size="sm" onPress={() => void store.followSession().catch(() => {})} />
            </If>
          }
        />
      </View>
    </If>
  );
}

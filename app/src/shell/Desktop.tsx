// Desktop and tablet chrome, v3 (design/previews/v3/desktop-main.png): one top
// bar (app name, sidebar toggle, tabs as rounded chips, "+", the Jump field,
// split and inspector toggles), main area with app-side splits, docked or
// overlay panels, and a status bar (machine · project · branch, counts).
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton, ResizablePanel, ResizablePanelGroup, Tab as BaseTab, Tabs } from "nsh/base";
import type { Store } from "../store";
import { itemKey, itemLabel, VIEW_GLYPHS, type NavItem, type ShellApi } from "../screens";
import { BOARD_STATUS, HarnessIcon, Icon, IconButton, iconFor, Label, Logo, Menu, type MenuEntry, Pill, StatusIndicator, TEXT_SIZE, TONE_TEXT, TONE_TOKEN, v3Status, V3_RADIUS, type Tone, type V3Status } from "../ui";
import type { Nav } from "./nav";
import type { PaneHostApi } from "../screens/panes";
import { SHORTCUTS, shortcutLabel } from "./menu";
import { agentEntries, currentBranch, currentProjectName, harnessOf, projectHostTabs, v3Counts } from "./status";
import { ItemContextMenu } from "../screens/overlays";
import { ScreenHost } from "./ScreenHost";
import { HostTabs, HostTabView, hostTabsOn, openHostTab, tabLabel } from "./HostLayout";
import { knownSpaces, SIDEBAR_WIDTH } from "./Sidebar";

/** Glyph and tone of an item (split header). */
export function itemGlyph(store: Store, item: NavItem): { glyph: string; tone: Tone } {
  if (item.kind === "view") return { glyph: VIEW_GLYPHS[item.view], tone: "muted" };
  if (item.kind === "machine") return { glyph: "⌂", tone: "muted" };
  if (item.kind === "project") return { glyph: "folder", tone: "muted" };
  const a = agentEntries(store).find((x) => x.name === item.name);
  if (!a) return { glyph: "$", tone: "muted" };
  const spec = BOARD_STATUS[a.status];
  return { glyph: spec.glyph, tone: spec.tone };
}

/** The v3 state and harness of an item's agent (tab chips); idle for views and pages. */
export function itemState(store: Store, item: NavItem): { status: V3Status; harness: string | null } {
  if (item.kind !== "agent") return { status: "idle", harness: null };
  const a = agentEntries(store).find((x) => x.name === item.name);
  return a ? { status: v3Status(a.status), harness: harnessOf(a.agent) } : { status: "idle", harness: null };
}

export interface ShellToolbarProps {
  store: Store;
  nav: Nav;
  shell: ShellApi;
  tablet: boolean;
  /** Linux / tablet: the ☰ menu (the application menu tree). */
  onMenu?: () => void;
  /** macOS: leave room for the native window controls. */
  windowControls?: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  inspectorShown: boolean;
  /** Split the current tab: pick what goes in the new split. */
  onSplit: () => void;
}

/** The one top bar (no breadcrumb band): app, tabs as chips, Jump field, toggles. */
export function ShellToolbar(props: ShellToolbarProps) {
  return (
    <View testID="toolbar" class="h-10 flex-row items-center gap-1 border-b border-hairline bg-sidebar px-2">
      <If when={props.windowControls}>
        <View class="w-[68px]" />
      </If>
      <If when={props.onMenu}>
        <IconButton testID="toolbar-menu" icon="menu" tone="muted" label="Menu" size="sm" onPress={props.onMenu} />
      </If>
      <View class="flex-row items-center gap-2 px-1">
        <Logo testID="toolbar-logo" size={18} />
        <Label tone="strong" medium>jonggrang</Label>
      </View>
      <IconButton testID="toolbar-palette" icon="search" tone="muted" label="Search" size="sm" onPress={props.shell.openPalette} />
      <IconButton
        testID="toolbar-sidebar"
        icon={props.tablet ? "menu" : "sidebar"}
        tone="muted"
        label={`Toggle sidebar (${shortcutLabel(SHORTCUTS.toggleSidebar())})`}
        size="sm"
        onPress={props.onToggleSidebar}
      />
      <View class="flex-1 flex-row items-center gap-1 pl-2">
        <If when={!props.tablet}>
          <TabStrip store={props.store} nav={props.nav} shell={props.shell} />
        </If>
      </View>
      <BaseButton
        testID="toolbar-search"
        accessibilityLabel="Jump to an agent or run"
        onPress={props.shell.openPalette}
        class={`h-7 w-64 flex-row items-center gap-2 bg-surface px-2 ${V3_RADIUS.row} hover:bg-raised`}
      >
        <Icon testID="toolbar-search-icon" name="search" size={14} tone="faint" />
        <Label class="flex-1" size="sm" tone="faint" truncate>Jump to an agent or run…</Label>
        <View class={`h-[18px] items-center justify-center bg-raised px-1 ${V3_RADIUS.sm}`}>
          <Text class="font-mono text-[10px] leading-[12px] text-muted-foreground">{shortcutLabel(SHORTCUTS.palette())}</Text>
        </View>
      </BaseButton>
      <If when={!props.tablet}>
        <IconButton
          testID="toolbar-split"
          icon="split"
          tone="muted"
          label={`Split right (${shortcutLabel(SHORTCUTS.splitRight())})`}
          size="sm"
          disabled={props.nav.selection()?.kind !== "agent"}
          onPress={props.onSplit}
        />
      </If>
      <IconButton
        testID="toolbar-inspector"
        icon="inspector"
        tone="muted"
        label={`Toggle inspector (${shortcutLabel(SHORTCUTS.toggleInspector())})`}
        size="sm"
        selected={props.inspectorShown}
        onPress={props.onToggleInspector}
      />
    </View>
  );
}

/** One app tab as a rounded chip: harness, label, a "Needs you" pill (or another status mark), close. */
function AppTabChip(props: { store: Store; nav: Nav; shell: ShellApi; id: string; items: NavItem[]; focus: number; pinned: boolean }) {
  const first = () => props.items[0];
  const active = () => props.nav.active() === props.id && !props.nav.activeHost();
  const state = () => {
    // A split tab shows its most urgent agent.
    const states = props.items.map((i) => itemState(props.store, i));
    return states.find((s) => s.status === "needs-you") ?? states.find((s) => s.status === "failed") ?? states[0];
  };
  const label = () => (props.items.length > 1 ? `${itemLabel(first())} +${props.items.length - 1}` : itemLabel(first()));
  return (
    <ItemContextMenu testID={`ctx-tab-${props.id}`} store={props.store} shell={props.shell} item={props.items[props.focus] ?? first()}>
      <BaseTab
        testID={`tab-${props.id}`}
        selected={active()}
        onPress={() => props.nav.active.set(props.id)}
        accessibilityLabel={props.items.map(itemLabel).join(" | ")}
        class={`group h-7 max-w-[220px] flex-row items-center gap-2 px-2.5 ${V3_RADIUS.row} ${active() ? "bg-raised" : "hover:bg-surface"}`}
      >
        <If when={state().harness}>
          <HarnessIcon harness={state().harness} />
        </If>
        <Text class={`font-sans text-[13px] leading-[18px] line-clamp-1 ${active() ? "font-medium text-strong" : "text-muted-foreground"} ${props.pinned || active() ? "" : "italic"}`}>
          {label()}
        </Text>
        <If when={state().status !== "idle"}>
          <StatusIndicator testID={`tab-${props.id}-status`} status={state().status} showIdle={false} />
        </If>
        <If when={active()}>
          <BaseButton testID={`tab-close-${props.id}`} accessibilityLabel="Close tab" onPress={() => props.nav.closeTab(props.id)} class={`h-4 w-4 items-center justify-center ${V3_RADIUS.sm} hover:bg-surface1`}>
            <Text class={`${TEXT_SIZE.xs} text-muted-foreground`}>×</Text>
          </BaseButton>
        </If>
      </BaseTab>
    </ItemContextMenu>
  );
}

/** Most tab chips the top bar draws (app + host); the rest go in the "⋯ N" overflow menu. */
export const MAX_TAB_CHIPS = 8;

/** A chip of the strip: an app tab or a host tab. */
export type Chip = { kind: "app" | "host"; id: string };

/**
 * The first `max` chips are shown, the rest hidden; a hidden active chip takes the last shown
 * place (so the active tab is always visible). Order is otherwise kept.
 */
export function capChips(chips: Chip[], max: number, isActive: (c: Chip) => boolean): { shown: Chip[]; hidden: Chip[] } {
  if (chips.length <= max) return { shown: chips, hidden: [] };
  const shown = chips.slice(0, max);
  const hidden = chips.slice(max);
  const a = hidden.findIndex(isActive);
  if (a >= 0 && max > 0) {
    const [active] = hidden.splice(a, 1);
    hidden.unshift(shown.pop()!);
    shown.push(active);
  }
  return { shown, hidden };
}

/** The tab chips in the top bar: the app's tabs, then the open project's host tabs (0.48), capped with an overflow menu, then "+". Right-click: the item's menu. */
export function TabStrip(props: { store: Store; nav: Nav; shell: ShellApi }) {
  const hostTabs = () => (hostTabsOn(props.store) ? projectHostTabs(props.store) : []);
  const chips = () =>
    capChips(
      [...props.nav.appTabs().map((t) => ({ kind: "app" as const, id: t.id })), ...hostTabs().map((t) => ({ kind: "host" as const, id: t.id }))],
      MAX_TAB_CHIPS,
      (c) => (c.kind === "app" ? props.nav.active() === c.id && !props.nav.activeHost() : props.nav.activeHost() === c.id),
    );
  const shownApp = () => {
    const ids = new Set(chips().shown.filter((c) => c.kind === "app").map((c) => c.id));
    return props.nav.appTabs().filter((t) => ids.has(t.id));
  };
  const shownHost = () => chips().shown.filter((c) => c.kind === "host").map((c) => c.id);
  const overflow = (): MenuEntry[] =>
    chips().hidden.map((c) => {
      if (c.kind === "host") {
        const t = hostTabs().find((x) => x.id === c.id);
        return { id: `host:${c.id}`, label: t ? tabLabel(t) : c.id };
      }
      const t = props.nav.appTabs().find((x) => x.id === c.id);
      const first = t?.items[0];
      return { id: `app:${c.id}`, label: first ? itemLabel(first) : c.id };
    });
  const pick = (id: string) => {
    const [kind, ...rest] = id.split(":");
    const key = rest.join(":");
    if (kind === "app") props.nav.active.set(key);
    else {
      const t = hostTabs().find((x) => x.id === key);
      if (t) openHostTab(props.store, props.nav, t);
    }
  };
  return (
    <View testID="tabstrip" class="flex-1 flex-row items-center gap-1">
      <Tabs accessibilityLabel="Open items" class="flex-row items-center gap-1">
        <Each of={shownApp()}>
          {(t) => <AppTabChip store={props.store} nav={props.nav} shell={props.shell} id={t().id} items={t().items} focus={t().focus} pinned={t().pinned} />}
        </Each>
      </Tabs>
      <If when={hostTabsOn(props.store)}>
        <HostTabs store={props.store} nav={props.nav} shown={shownHost()} />
      </If>
      <If when={chips().hidden.length > 0}>
        <Menu
          testID="tab-overflow"
          items={overflow()}
          onSelect={pick}
          trigger={
            <BaseButton
              testID="tab-overflow-button"
              accessibilityLabel={`${chips().hidden.length} more tabs`}
              class={`h-7 flex-row items-center px-2 ${V3_RADIUS.row} hover:bg-surface`}
            >
              <Text class="font-sans text-[13px] leading-[18px] text-muted-foreground">{`⋯ ${chips().hidden.length}`}</Text>
            </BaseButton>
          }
        />
      </If>
      <IconButton testID="tab-new" icon="plus" tone="muted" label="New tab" size="sm" onPress={props.shell.openPalette} />
    </View>
  );
}

/** One status-bar count: drawn mark + text; hidden at zero. */
function Count(props: { testID: string; n: number; label: string; status: V3Status }) {
  return (
    <If when={props.n > 0}>
      <View testID={props.testID} accessibilityLabel={`${props.n} ${props.label}`} class="flex-row items-center gap-1.5">
        <If
          when={props.status === "working" || props.status === "done"}
          else={<Pill label={`${props.n} ${props.label}`} tone={props.status === "failed" ? "red" : "amber"} />}
        >
          <StatusIndicator status={props.status} />
          <Label size="sm" tone="muted">{`${props.n} ${props.label}`}</Label>
        </If>
      </View>
    </If>
  );
}

/** The bottom status bar: `devbox · app · main`, then working / done / failed / needs you. */
export function StatusBar(props: { store: Store; shell: ShellApi }) {
  const s = props.store;
  const c = () => v3Counts(s);
  // Always machine · project · branch: the branch git_status read, else the one last seen (Sidebar's known spaces).
  const branch = () => {
    const m = s.conn().machine;
    const p = currentProjectName(s);
    return currentBranch(s) ?? (m && p ? (knownSpaces()[m]?.find((k) => k.name === p)?.branch ?? null) : null);
  };
  const where = () => [s.conn().machine, currentProjectName(s), branch()].filter(Boolean).join(" · ") || "not connected";
  const offline = () => s.conn().machine !== null && !s.online();
  const mode = () => s.mode();
  return (
    <View testID="statusbar" class="h-7 flex-row items-center gap-3 border-t border-hairline bg-sidebar px-3">
      <Label testID="status-where" size="sm" tone="faint" truncate>{where()}</Label>
      <If when={offline()}>
        <Label testID="status-offline" size="sm" tone="amber">offline · reconnecting…</Label>
      </If>
      <If when={!offline() && mode() && mode() !== "full"}>
        <Pill testID="status-mode" label={mode() ?? ""} tone="neutral" />
      </If>
      <View class="flex-1" />
      <BaseButton testID="status-counts" accessibilityLabel="Open the Inbox" onPress={() => props.shell.open({ kind: "view", view: "inbox" })} class="flex-row items-center gap-3">
        <Count testID="status-working" n={c().working} label="working" status="working" />
        <Count testID="status-done" n={c().done} label="done" status="done" />
        <Count testID="status-failed" n={c().failed} label="failed" status="failed" />
        <Count testID="status-needs" n={c().needs} label="needs you" status="needs-you" />
      </BaseButton>
    </View>
  );
}

/** The active tab's content: one screen, or app-side splits with compact headers. */
export function MainArea(props: { store: Store; nav: Nav; shell: ShellApi; single?: boolean }) {
  const tab = () => props.nav.activeTab();
  const items = () => (props.single ? (props.nav.selection() ? [props.nav.selection()!] : []) : tab()?.items ?? []);
  const host = () => (props.single ? null : props.nav.activeHost());
  return (
    <View testID="main" class="flex-1 flex-col bg-background">
      <If when={host()}>
        {(h) => (
          <Each of={[h()]}>
            {(id) => <HostTabView store={props.store} nav={props.nav} shell={props.shell} tab={id()} />}
          </Each>
        )}
      </If>
      <If when={!host()}>
      <If
        when={items().length > 1}
        else={
          <Each of={items()}>
            {(item) => (
              <View testID="content" class="flex-1 flex-col">
                <ScreenHost store={props.store} shell={props.shell} item={item()} />
              </View>
            )}
          </Each>
        }
      >
        <ResizablePanelGroup testID="splits" axis={tab()?.axis ?? "horizontal"} handleClass="bg-hairline" handleAccessibilityLabel="Resize split">
          <Each of={items()}>
            {(item, i) => (
              <ResizablePanel minSize={200}>
                <View testID={`split-${i()}`} class="flex-1 flex-col">
                  <BaseButton
                    testID={`split-header-${i()}`}
                    accessibilityLabel={itemLabel(item())}
                    onPress={() => props.nav.focusIndex(i())}
                    class={`h-7 flex-row items-center gap-1.5 border-b border-hairline px-2 ${tab()?.focus === i() ? "bg-surface" : ""}`}
                  >
                    {iconFor(itemGlyph(props.store, item()).glyph) ? (
                      <Icon name={iconFor(itemGlyph(props.store, item()).glyph)!} size={14} color={TONE_TOKEN[itemGlyph(props.store, item()).tone]} />
                    ) : (
                      <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[itemGlyph(props.store, item()).tone]}`}>{itemGlyph(props.store, item()).glyph}</Text>
                    )}
                    <Text class={`flex-1 ${TEXT_SIZE.sm} text-foreground line-clamp-1`}>{itemLabel(item())}</Text>
                    <BaseButton
                      testID={`split-close-${i()}`}
                      accessibilityLabel="Close split"
                      onPress={() => {
                        props.nav.focusIndex(i());
                        props.nav.closeSplit();
                      }}
                      class="h-4 w-4 items-center justify-center rounded-sm hover:bg-surface1"
                    >
                      <Text class={`${TEXT_SIZE.xs} text-muted-foreground`}>×</Text>
                    </BaseButton>
                  </BaseButton>
                  <View class="flex-1 flex-col">
                    {/* Only the focused split's pane shows its composer (PaneHostApi.paneFocused). */}
                    <ScreenHost store={props.store} shell={{ ...props.shell, paneFocused: () => tab()?.focus === i() } as PaneHostApi} item={item()} />
                  </View>
                </View>
              </ResizablePanel>
            )}
          </Each>
        </ResizablePanelGroup>
      </If>
      </If>
    </View>
  );
}

/** A panel sliding over the main view (tablet sidebar, narrow-desktop inspector). */
export function OverlayPanel(props: { side: "left" | "right"; testID: string; onClose: () => void; children?: JSX.Element }) {
  return (
    <View class="absolute inset-0 flex-row">
      <If when={props.side === "right"}>
        <BaseButton testID={`${props.testID}-scrim`} accessibilityLabel="Close" onPress={props.onClose} class="flex-1 bg-crust/40" />
      </If>
      <View testID={props.testID} class={`w-80 flex-col bg-sidebar ${props.side === "left" ? "border-r" : "border-l"} border-hairline`}>
        {props.children}
      </View>
      <If when={props.side === "left"}>
        <BaseButton testID={`${props.testID}-scrim`} accessibilityLabel="Close" onPress={props.onClose} class="flex-1 bg-crust/40" />
      </If>
    </View>
  );
}

/** Desktop body: resizable sidebar | main (tabs + splits) | docked inspector. */
export function DesktopBody(props: {
  store: Store;
  nav: Nav;
  shell: ShellApi;
  sidebar: JSX.Element;
  inspector: JSX.Element;
  inspectorDocked: boolean;
}) {
  return (
    <ResizablePanelGroup testID="desktop-panels" class="flex-1" handleClass="bg-hairline" handleAccessibilityLabel="Resize panel">
      <ResizablePanel size={SIDEBAR_WIDTH} minSize={200} maxSize={400} fixed visible={props.nav.sidebarOpen()}>
        {props.sidebar}
      </ResizablePanel>
      <ResizablePanel minSize={560}>
        <View class="flex-1 flex-col">
          <MainArea store={props.store} nav={props.nav} shell={props.shell} />
        </View>
      </ResizablePanel>
      <ResizablePanel size={300} minSize={260} maxSize={420} fixed visible={props.nav.inspectorOpen() && props.inspectorDocked}>
        {props.inspector}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

/** Key of the selection for the sidebar highlight. */
export const selectedKey = (nav: Nav) => {
  const s = nav.selection();
  return s ? itemKey(s) : null;
};

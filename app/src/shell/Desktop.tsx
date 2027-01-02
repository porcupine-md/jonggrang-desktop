// Desktop and tablet chrome. v4 desktop (design/v4-SPEC.md §1): no top bar and no tab chips;
// the sidebar carries the project, nav and connection, the main area shows one view (or an
// app-side split), and while reconnecting the last data stays, greyed, under a banner (§3.6);
// so does it while the open project's refresh keeps failing (StaleBanner).
// Tablet keeps the v3 top bar (menu, sidebar overlay, Jump field, inspector) and status bar.
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton, ResizablePanel, ResizablePanelGroup } from "nsh/base";
import type { Store } from "../store";
import { itemKey, itemLabel, VIEW_GLYPHS, type NavItem, type ShellApi } from "../screens";
import { ActionButton, BOARD_STATUS, Icon, IconButton, iconFor, Label, Logo, Pill, StatusIndicator, TEXT_SIZE, TONE_TEXT, TONE_TOKEN, V3_RADIUS, type Tone, type V3Status } from "../ui";
import type { Nav } from "./nav";
import type { PaneHostApi } from "../screens/panes";
import { SHORTCUTS, shortcutLabel } from "./menu";
import { agentEntries, currentBranch, currentProjectName, v3Counts } from "./status";
import { ScreenHost } from "./ScreenHost";
import { HostTabView } from "./HostLayout";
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
      <View class="flex-1" />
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
                    {/* Only the focused split's pane shows its composer (PaneHostApi.paneFocused); the pane still renders the v4 Workspace (no hostSplit). */}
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

/** §3.6: while the connected machine is unreachable, a banner over the last data (which stays, greyed). */
export function ReconnectBanner(props: { store: Store }) {
  const s = props.store;
  const offline = () => s.conn().machine !== null && !s.online();
  return (
    <If when={offline()}>
      <View testID="reconnect-banner" class="h-9 flex-row items-center gap-2 border-b border-hairline bg-tone-amber-bg px-4">
        <View class="h-[7px] w-[7px] rounded-full bg-tone-amber" />
        <Label class="flex-1" size="sm" tone="amber" truncate>{`Reconnecting to ${s.conn().machine ?? "the machine"}… showing the last data`}</Label>
        <ActionButton testID="reconnect-retry" label="Retry now" kind="ghost" size="sm" onPress={() => void Promise.resolve(s.reconnect()).catch(() => {})} />
      </View>
    </If>
  );
}

/**
 * The open project's refresh keeps failing (store.refreshStale): a slim banner over the last data,
 * greyed as while reconnecting. It clears itself on the next success; Retry reads again now.
 * Background projects stay quiet (Machines page only).
 */
export function StaleBanner(props: { store: Store }) {
  const s = props.store;
  const stale = () => (s.online() ? s.refreshStale() : null);
  const name = () => currentProjectName(s) ?? stale()?.project ?? "the project";
  return (
    <If when={stale() !== null}>
      <View testID="stale-banner" class="h-9 flex-row items-center gap-2 border-b border-hairline bg-tone-amber-bg px-4">
        <View class="h-[7px] w-[7px] rounded-full bg-tone-amber" />
        <Label testID="stale-banner-label" class="flex-1" size="sm" tone="amber" truncate>{`Can't refresh ${name()}: ${stale()?.reason ?? ""}`}</Label>
        <ActionButton testID="stale-retry" label="Retry" kind="ghost" size="sm" onPress={() => void s.retryRefresh()} />
      </View>
    </If>
  );
}

/** Desktop body: sidebar | main (one view, or app-side splits, under the reconnect banner) | docked inspector. */
export function DesktopBody(props: {
  store: Store;
  nav: Nav;
  shell: ShellApi;
  sidebar: JSX.Element;
  inspector: JSX.Element;
  inspectorDocked: boolean;
  /** Drawn over the main area (right of the sidebar): the task drawer host. */
  overlay?: JSX.Element;
  /** The app toast stack, drawn inside the sidebar column (it takes the live sidebar width). */
  toastStack?: JSX.Element;
  /** The app toasts while the sidebar is hidden: an in-flow band at the top of the main area. */
  toastBand?: JSX.Element;
}) {
  const offline = () => props.store.conn().machine !== null && !props.store.online();
  const greyed = () => offline() || props.store.refreshStale() !== null;
  return (
    <ResizablePanelGroup testID="desktop-panels" class="flex-1" handleClass="bg-hairline" handleAccessibilityLabel="Resize panel">
      <ResizablePanel size={SIDEBAR_WIDTH} minSize={200} maxSize={400} fixed visible={props.nav.sidebarOpen()}>
        <View testID="sidebar-column" class="relative flex-1 flex-col">
          {props.sidebar}
          <If when={props.nav.sidebarOpen()}>{props.toastStack}</If>
        </View>
      </ResizablePanel>
      <ResizablePanel minSize={560}>
        <View testID="desktop-main" class="relative flex-1 flex-col">
          <ReconnectBanner store={props.store} />
          <StaleBanner store={props.store} />
          <If when={!props.nav.sidebarOpen()}>{props.toastBand}</If>
          <View testID="desktop-content" class={`flex-1 flex-col ${greyed() ? "opacity-60" : ""}`}>
            <MainArea store={props.store} nav={props.nav} shell={props.shell} />
          </View>
          <If when={!props.nav.sidebarOpen()}>
            <View class="absolute left-2 top-2">
              <IconButton testID="show-sidebar" icon="sidebar" tone="muted" label={`Show sidebar (${shortcutLabel(SHORTCUTS.toggleSidebar())})`} size="sm" onPress={props.nav.toggleSidebar} />
            </View>
          </If>
          {props.overlay}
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

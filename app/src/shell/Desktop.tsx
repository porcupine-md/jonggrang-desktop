// Desktop and tablet chrome (docs/design/README.md §4, §7): toolbar, native
// tab strip, main area with app-side splits, docked or overlay panels.
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton, ResizablePanel, ResizablePanelGroup, Tab as BaseTab, Tabs } from "nsh/base";
import type { Store } from "../store";
import { itemKey, itemLabel, VIEW_GLYPHS, type NavItem, type ShellApi } from "../screens";
import { BOARD_STATUS, IconButton, Mono, TEXT_SIZE, TONE_TEXT, Toolbar, type Tone } from "../ui";
import type { Nav } from "./nav";
import { SHORTCUTS, shortcutLabel } from "./menu";
import { agentEntries, counts } from "./status";
import { ItemContextMenu } from "../screens/overlays";
import { ScreenHost } from "./ScreenHost";
import { HostTabs, HostTabView, hostTabsOn } from "./HostLayout";

/** Glyph and tone of an item (tab label, split header). */
export function itemGlyph(store: Store, item: NavItem): { glyph: string; tone: Tone } {
  if (item.kind === "view") return { glyph: VIEW_GLYPHS[item.view], tone: "muted" };
  if (item.kind === "machine") return { glyph: "⌂", tone: "muted" };
  if (item.kind === "project") return { glyph: "▸", tone: "muted" };
  const a = agentEntries(store).find((x) => x.name === item.name);
  if (!a) return { glyph: "$", tone: "muted" };
  const spec = BOARD_STATUS[a.status];
  return { glyph: spec.glyph, tone: spec.tone };
}

/** `machine › project › agent` for the toolbar. */
export function breadcrumb(store: Store, item: NavItem | null): string {
  if (!item) return "Jonggrang";
  const parts: string[] = [];
  const many = store.machines().length > 1;
  if (item.kind === "agent") {
    if (many && item.machine) parts.push(item.machine);
    if (item.project) parts.push(item.project);
  } else if (item.kind === "project" && many && item.machine) parts.push(item.machine);
  parts.push(itemLabel(item));
  return parts.join(" › ");
}

function Pill(props: { testID: string; glyph: string; count: number; tone: Tone; label: string; onPress: () => void }) {
  return (
    <If when={props.count > 0}>
      <BaseButton testID={props.testID} accessibilityLabel={`${props.count} ${props.label}`} onPress={props.onPress} class="h-6 flex-row items-center gap-1 rounded-sm px-1.5 hover:bg-accent">
        <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[props.tone]}`}>{props.glyph}</Text>
        <Text class={`font-mono ${TEXT_SIZE.sm} text-foreground`}>{String(props.count)}</Text>
      </BaseButton>
    </If>
  );
}

export interface ShellToolbarProps {
  store: Store;
  nav: Nav;
  shell: ShellApi;
  tablet: boolean;
  /** Linux / tablet: the ☰ menu (the application menu tree). */
  onMenu?: () => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  inspectorShown: boolean;
  /** Split the current tab: pick what goes in the new split. */
  onSplit: () => void;
}

/** The unified toolbar row (§4.2). */
export function ShellToolbar(props: ShellToolbarProps) {
  const c = () => counts(props.store);
  const mode = () => props.store.mode();
  const offline = () => props.store.conn().machine !== null && !props.store.online();
  return (
    <Toolbar
      testID="toolbar"
      title={breadcrumb(props.store, props.nav.selection())}
      leading={
        <View class="flex-row items-center gap-1">
          <If when={props.onMenu}>
            <IconButton testID="toolbar-menu" icon="☰" label="Menu" size="sm" onPress={props.onMenu} />
          </If>
          <IconButton testID="toolbar-sidebar" icon={props.tablet ? "☰" : "◧"} label={`Toggle sidebar (${shortcutLabel(SHORTCUTS.toggleSidebar())})`} size="sm" onPress={props.onToggleSidebar} />
          <IconButton testID="toolbar-back" icon="‹" label="Back" size="sm" disabled={!props.nav.canGoBack()} onPress={props.nav.back} />
          <IconButton testID="toolbar-forward" icon="›" label="Forward" size="sm" disabled={!props.nav.canGoForward()} onPress={props.nav.forward} />
        </View>
      }
      trailing={
        <View class="flex-row items-center gap-2">
          <BaseButton testID="toolbar-search" accessibilityLabel="Search or run" onPress={props.shell.openPalette} class="h-7 w-56 flex-row items-center gap-2 rounded-(--radius) border border-border bg-background px-2 hover:bg-accent">
            <Text class={`font-mono ${TEXT_SIZE.sm} text-muted-foreground`}>⌕</Text>
            <Text class={`flex-1 ${TEXT_SIZE.sm} text-muted-foreground`}>Search or run…</Text>
            <Text class={`font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{shortcutLabel(SHORTCUTS.palette())}</Text>
          </BaseButton>
          <If when={offline()}>
            <Mono testID="toolbar-offline" size="xs" tone="muted">○ offline · reconnecting…</Mono>
          </If>
          <If when={!offline() && mode() && mode() !== "full"}>
            <Mono testID="toolbar-mode" size="xs" tone="warn">{mode() ?? ""}</Mono>
          </If>
          <Pill testID="pill-working" glyph="◐" count={c().working} tone="info" label="working" onPress={() => props.shell.open({ kind: "view", view: "activity" })} />
          <Pill testID="pill-needs" glyph="●" count={c().needs} tone="error" label="need you" onPress={() => props.shell.open({ kind: "view", view: "inbox" })} />
          <Pill testID="pill-approval" glyph="◇" count={c().approval} tone="review" label="awaiting approval" onPress={() => props.shell.open({ kind: "view", view: "board" })} />
          <If when={!props.tablet}>
            <IconButton
              testID="toolbar-split"
              icon="⊟"
              label={`Split right (${shortcutLabel(SHORTCUTS.splitRight())})`}
              size="sm"
              disabled={props.nav.selection()?.kind !== "agent"}
              onPress={props.onSplit}
            />
          </If>
          <IconButton testID="toolbar-inspector" icon="◨" label={`Toggle inspector (${shortcutLabel(SHORTCUTS.toggleInspector())})`} size="sm" selected={props.inspectorShown} onPress={props.onToggleInspector} />
        </View>
      }
    />
  );
}

/** The native tab strip (§4.5): one tab per open item, then the host's tabs (0.48); hidden with one tab and no host tabs. Right-click: the item's menu. */
export function TabStrip(props: { store: Store; nav: Nav; shell: ShellApi }) {
  return (
    <View testID="tabstrip" class="h-8 flex-row items-end border-b border-border bg-card px-2">
      <Tabs accessibilityLabel="Open items" class="flex-row items-end gap-0.5">
        <Each of={props.nav.appTabs()}>
          {(t) => (
            <ItemContextMenu testID={`ctx-tab-${t().id}`} store={props.store} shell={props.shell} item={t().items[t().focus] ?? t().items[0]}>
              <BaseTab
                testID={`tab-${t().id}`}
                selected={props.nav.active() === t().id}
                onPress={() => props.nav.active.set(t().id)}
                accessibilityLabel={t().items.map(itemLabel).join(" | ")}
                class="group h-7 min-w-[120px] max-w-[220px] flex-row items-center gap-1.5 rounded-t-(--radius) px-2.5 hover:bg-accent selected:bg-background"
              >
                <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[itemGlyph(props.store, t().items[0]).tone]}`}>{itemGlyph(props.store, t().items[0]).glyph}</Text>
                <Text class={`flex-1 ${TEXT_SIZE.sm} text-subtext group-selected:text-foreground line-clamp-1 ${t().pinned ? "" : "italic"}`}>
                  {t().items.length > 1 ? `${itemLabel(t().items[0])} +${t().items.length - 1}` : itemLabel(t().items[0])}
                </Text>
                <BaseButton testID={`tab-close-${t().id}`} accessibilityLabel="Close tab" onPress={() => props.nav.closeTab(t().id)} class="h-4 w-4 items-center justify-center rounded-sm hover:bg-surface1">
                  <Text class={`${TEXT_SIZE.xs} text-muted-foreground`}>×</Text>
                </BaseButton>
              </BaseTab>
            </ItemContextMenu>
          )}
        </Each>
      </Tabs>
      <If when={hostTabsOn(props.store)}>
        <HostTabs store={props.store} nav={props.nav} />
      </If>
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
        <ResizablePanelGroup testID="splits" axis={tab()?.axis ?? "horizontal"} handleClass="bg-border" handleAccessibilityLabel="Resize split">
          <Each of={items()}>
            {(item, i) => (
              <ResizablePanel minSize={200}>
                <View testID={`split-${i()}`} class="flex-1 flex-col">
                  <BaseButton
                    testID={`split-header-${i()}`}
                    accessibilityLabel={itemLabel(item())}
                    onPress={() => props.nav.focusIndex(i())}
                    class={`h-7 flex-row items-center gap-1.5 border-b border-border px-2 ${tab()?.focus === i() ? "border-t-2 border-t-ring" : ""}`}
                  >
                    <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[itemGlyph(props.store, item()).tone]}`}>{itemGlyph(props.store, item()).glyph}</Text>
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
                    <ScreenHost store={props.store} shell={props.shell} item={item()} />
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
      <View testID={props.testID} class={`w-80 flex-col bg-sidebar ${props.side === "left" ? "border-r" : "border-l"} border-border`}>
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
    <ResizablePanelGroup testID="desktop-panels" class="flex-1" handleClass="bg-sidebar-border" handleAccessibilityLabel="Resize panel">
      <ResizablePanel size={240} minSize={200} maxSize={360} fixed visible={props.nav.sidebarOpen()}>
        {props.sidebar}
      </ResizablePanel>
      <ResizablePanel minSize={560}>
        <View class="flex-1 flex-col">
          <If when={props.nav.tabs().length > 1 || hostTabsOn(props.store)}>
            <TabStrip store={props.store} nav={props.nav} shell={props.shell} />
          </If>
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

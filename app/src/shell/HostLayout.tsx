// Host tabs (0.48): the candi tabs of the connected machine, each drawn with
// the host's own split tree (layout_get: direction, ratio, zoomed pane).
// Dragging a divider resizes the host split (split_resize, debounced); a tab
// is renamed (tab_rename, from its right-click menu) and reordered by dragging (tab_move). Live through
// the store: layout.changed reloads the tree, tab.moved / tab.renamed re-run
// tab_list. Read-only disables the edits with a tooltip. A 0.47 host lists no
// layout_get: the host tabs are hidden and the app's flat tabs stay.
import { effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton, ContextMenu, MenuItem, ResizablePanel, ResizablePanelGroup, Tab as BaseTab } from "nsh/base";
import type { LayoutInfo, LayoutNode, Pane, Store, Tab } from "../store";
import type { NavItem, ShellApi } from "../screens";
import type { PaneHostApi } from "../screens/panes";
import { ConfirmDialog, resolveAgentStatus, StatusIndicator, TEXT_SIZE, v3Status, V3_RADIUS, worstStatus, type ConfirmSpec, type V3Status } from "../ui";
import type { Nav } from "./nav";
import { ScreenHost } from "./ScreenHost";
import { projectHostTabs } from "./status";

/** Test-ID-safe form of a host id (`w1:t1` → `w1-t1`). */
export const slug = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "-");

/** The host lists layout_get (or has not said yet) and has tabs: the host-tab section shows (the open project's tabs only). */
export const hostTabsOn = (store: Store) => store.online() && store.supports("layout_get") && store.tabs().length > 0;

export const READ_ONLY_TIP = "Read-only: layout edits are disabled on this machine";

/** Pane ids of a split tree, in tree order (left/top first). */
export function treeOrder(node: LayoutNode | null | undefined): string[] {
  if (!node) return [];
  if (node.type === "pane") return node.pane ? [node.pane] : [];
  return (node.children ?? []).flatMap(treeOrder);
}

/** A stable key of a subtree's structure (not its ratios). */
export function shapeOf(node: LayoutNode): string {
  if (node.type === "pane") return node.pane ?? "?";
  return `${node.direction ?? "right"}(${(node.children ?? []).map(shapeOf).join(",")})`;
}

/** Panes of a host tab in tree order: the layout's, else tab_list/pane_list order. */
export function tabPanes(store: Store, tab: string): string[] {
  const l = store.layouts()[tab];
  if (l) {
    const order = treeOrder(l.root);
    return order.length ? order : l.panes;
  }
  return store.panes().filter((p) => p.tab === tab).map((p) => p.id);
}

/** The NavItem that shows a host pane (an agent's view, or a shell's). */
export function paneItem(store: Store, pane: Pane | undefined, id: string): NavItem {
  const machine = store.conn().machine ?? null;
  if (pane?.agent?.name) return { kind: "agent", name: pane.agent.name, pane: id, project: pane.project ?? pane.agent.project ?? null, machine };
  return { kind: "agent", name: pane?.title ?? id, pane: id, project: pane?.project ?? null, machine };
}

export const tabLabel = (t: Tab) => t.label || t.id;

/** The most urgent v3 state among a host tab's panes (a tab that needs you gets the amber pill). */
export function tabState(store: Store, tab: string): V3Status {
  const ids = new Set(tabPanes(store, tab));
  const panes = store.panes().filter((p) => ids.has(p.id) && (p.agent || p.program_status));
  const team = (p: Pane) => store.agents().find((a) => a.name === p.agent?.name)?.status;
  return v3Status(worstStatus(panes.map((p) => resolveAgentStatus(p, team(p)))));
}

/** Tooltip element for a disabled edit. */
function Tip(props: { text: string }) {
  return (
    <View class="rounded-sm border border-border bg-popover px-2 py-1">
      <Text class={`${TEXT_SIZE.xs} text-popover-foreground`}>{props.text}</Text>
    </View>
  );
}

/** Opens host tab `t`'s mirror, focused on the host's focused pane. */
export function openHostTab(store: Store, nav: Nav, t: Tab): void {
  const ids = tabPanes(store, t.id);
  const panes = store.panes();
  const focus = ids.indexOf(store.layouts()[t.id]?.focused_pane ?? "");
  nav.openHost(t.id, ids.map((id) => paneItem(store, panes.find((p) => p.id === id), id)), Math.max(0, focus));
}

/**
 * The host-tab section of the tab strip: the open project's candi tabs only (projectHostTabs),
 * never other projects' or sessions'. `shown` limits it to the chips that fit (the rest are in
 * the strip's overflow menu).
 */
export function HostTabs(props: { store: Store; nav: Nav; shown?: string[] }) {
  const dialog = signal<ConfirmSpec | null>(null);
  const canEdit = () => props.store.canAct();
  /** The project's tabs (reorder positions count all of them). */
  const tabs = () => projectHostTabs(props.store);
  const visible = () => (props.shown ? tabs().filter((t) => props.shown!.includes(t.id)) : tabs());

  const open = (t: Tab) => openHostTab(props.store, props.nav, t);
  const rename = (t: Tab) => {
    if (!canEdit()) return;
    dialog.set({
      title: "Rename Tab",
      message: `Renames ${tabLabel(t)} on the host.`,
      confirmLabel: "Rename",
      fields: [{ id: "label", label: "Name", value: tabLabel(t), required: true }],
      run: (v) => props.store.tabRename(t.id, v.label.trim()),
    });
  };
  /** Drop `from` on `onto`: it takes `onto`'s place among its workspace's tabs (1 = first). */
  const move = (from: string, onto: Tab) => {
    if (!canEdit() || from === onto.id) return;
    const same = tabs().filter((t) => (t.workspace ?? "") === (onto.workspace ?? ""));
    const position = same.findIndex((t) => t.id === onto.id) + 1;
    if (position > 0) void props.store.tabMove(from, position).catch(() => {});
  };
  const sameWs = (v: unknown, onto: Tab) => {
    const id = (v as { hostTab?: string } | null)?.hostTab;
    const from = id ? tabs().find((t) => t.id === id) : undefined;
    return !!from && (from.workspace ?? "") === (onto.workspace ?? "");
  };

  return (
    <View testID="host-tabs" class="flex-row items-center gap-1" tooltip={canEdit() ? undefined : <Tip text={READ_ONLY_TIP} />}>
      <Each of={visible()} key={(t) => t.id}>
        {(t) => (
          <View
            testID={`htab-drop-${slug(t().id)}`}
            dragValue={canEdit() ? { hostTab: t().id } : undefined}
            canDrop={(v) => canEdit() && sameWs(v, t())}
            onDrop={(e) => move((e.value as { hostTab: string }).hostTab, t())}
            class={`data-drag-over:bg-primary/20 ${V3_RADIUS.row}`}
          >
            <ContextMenu
              testID={`htab-ctx-${slug(t().id)}`}
              title={tabLabel(t())}
              items={[{ id: "rename", label: "Rename Tab…", disabled: !canEdit() }]}
              onSelect={(e) => e.id === "rename" && rename(t())}
              popupClass="min-w-48 flex-col rounded-[6px] bg-raised p-1"
              trigger={
                <BaseTab
                  testID={`htab-${slug(t().id)}`}
                  selected={props.nav.activeHost() === t().id}
                  onPress={() => open(t())}
                  accessibilityLabel={`Host tab ${tabLabel(t())}`}
                  class={`group h-7 max-w-[220px] flex-row items-center gap-2 px-2.5 ${V3_RADIUS.row} ${props.nav.activeHost() === t().id ? "bg-raised" : "hover:bg-surface"}`}
                >
                  <Text class={`font-sans text-[13px] leading-[18px] line-clamp-1 ${props.nav.activeHost() === t().id ? "font-medium text-strong" : "text-muted-foreground"}`}>
                    {tabLabel(t())}
                  </Text>
                  <If when={tabState(props.store, t().id) !== "idle"}>
                    <StatusIndicator testID={`htab-status-${slug(t().id)}`} status={tabState(props.store, t().id)} showIdle={false} />
                  </If>
                </BaseTab>
              }
            >
              {/* Rename lives here, not as a pencil on the active tab (v3). */}
              <MenuItem
                testID={`htab-rename-${slug(t().id)}`}
                disabled={!canEdit()}
                accessibilityLabel="Rename tab on host"
                onSelect={() => rename(t())}
                class="group h-7 flex-row items-center rounded-[4px] px-2 focus:bg-surface1 hover:bg-surface1"
              >
                <Text class={`font-sans text-[13px] leading-[18px] text-foreground group-focus:text-strong group-hover:text-strong ${canEdit() ? "" : "opacity-50"}`}>
                  Rename Tab…
                </Text>
              </MenuItem>
            </ContextMenu>
          </View>
        )}
      </Each>
      <ConfirmDialog testID="htab-dialog" spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

/** Pane id that `split_resize` takes for a split, with how to turn the first child's share into it. */
function resizeTarget(node: LayoutNode): { pane: string; share: (first: number) => number } | null {
  const [a, b] = node.children ?? [];
  if (a?.type === "pane" && a.pane) return { pane: a.pane, share: (r) => r };
  if (b?.type === "pane" && b.pane) return { pane: b.pane, share: (r) => 1 - r };
  return null;
}

const clamp = (r: number) => Math.min(0.9, Math.max(0.1, Math.round(r * 100) / 100));

export const RESIZE_DEBOUNCE_MS = 250;

interface TreeCtx {
  store: Store;
  shell: ShellApi;
  nav: Nav;
  layout: () => LayoutInfo;
}

/** Points of a pane's v3 header line (AgentView's agent-header). */
export const PANE_HEADER_H = 28;
/** A stacked pane shorter than this many terminal rows collapses to its header line. */
export const MIN_PANE_ROWS = 12;
/** Points of one terminal row at the default 13 pt size. */
const ROW_H = 18;
const MIN_PANE_H = PANE_HEADER_H + MIN_PANE_ROWS * ROW_H;

/**
 * How many of `n` stacked panes stay open in a column `height` points tall,
 * each at least MIN_PANE_ROWS readable rows, the others reduced to their
 * header line. At least one stays open.
 */
export function openCount(height: number, n: number): number {
  for (let k = n; k > 1; k--) if ((height - (n - k) * PANE_HEADER_H) / k >= MIN_PANE_H) return k;
  return 1;
}

/** The panes of a column (a chain of "down" splits of panes), or null when it holds other splits. */
export function columnPanes(node: LayoutNode): string[] | null {
  if (node.type === "pane") return node.pane ? [node.pane] : null;
  if (node.direction !== "down") return null;
  const out: string[] = [];
  for (const c of node.children ?? []) {
    const sub = columnPanes(c);
    if (!sub) return null;
    out.push(...sub);
  }
  return out;
}

function HostPane(props: { ctx: TreeCtx; pane: string; collapsed?: boolean }) {
  const s = props.ctx.store;
  const nav = props.ctx.nav;
  const pane = () => s.panes().find((p) => p.id === props.pane);
  const item = () => paneItem(s, pane(), props.pane);
  const focused = () => isFocused(props.ctx, props.pane);
  const zoomed = () => props.ctx.layout().zoomed === props.pane;
  const focus = () => {
    if (focused()) return;
    const i = nav.activeTab()?.items.findIndex((x) => x.kind === "agent" && x.pane === props.pane) ?? -1;
    if (i >= 0) nav.focusIndex(i);
  };
  // The pane's own v3 header is its only title line; the split adds focus and
  // collapse, and the pane id goes in the header's tooltip.
  const shell: PaneHostApi = {
    ...props.ctx.shell,
    hostSplit: true,
    paneFocused: focused,
    paneCollapsed: () => !!props.collapsed,
    paneId: props.pane,
  };
  return (
    <View
      testID={`hpane-${slug(props.pane)}`}
      accessibilityLabel={item().kind === "agent" ? `${(item() as { name: string }).name} (${props.pane})` : props.pane}
      onMouseUp={focus}
      onFocusIn={focus}
      class="flex-1 flex-col"
    >
      <If when={zoomed()}>
        <View testID={`hpane-zoomed-${slug(props.pane)}`} accessibilityLabel="Zoomed on the host" class="absolute right-24 top-1.5 z-10 rounded-[4px] bg-raised px-1.5">
          <Text class={`font-mono ${TEXT_SIZE.xs} text-warn`}>⤢ zoomed</Text>
        </View>
      </If>
      <Each of={[item()]} key={(i) => (i.kind === "agent" ? `${i.name}|${i.pane}` : i.kind)}>
        {(i) => <ScreenHost store={s} shell={shell} item={i()} />}
      </Each>
    </View>
  );
}

const isFocused = (ctx: TreeCtx, pane: string) => {
  const sel = ctx.nav.selection();
  return sel?.kind === "agent" && sel.pane === pane;
};

/**
 * A column of stacked panes: the host's split tree while every pane gets
 * MIN_PANE_ROWS rows; when the column is too short, the extras (never the
 * focused pane) collapse to their header line and the rest share the height.
 */
function HostColumn(props: { ctx: TreeCtx; node: LayoutNode; panes: string[] }) {
  const height = signal(0);
  /** The panes that stay open, joined (a stable value for If), or "" when all are. */
  const open = () => {
    const ids = props.panes;
    const k = height() > 0 ? openCount(height(), ids.length) : ids.length;
    if (k >= ids.length) return "";
    const keep = ids.slice(0, k);
    const f = ids.find((id) => isFocused(props.ctx, id));
    if (f && !keep.includes(f)) keep[k - 1] = f;
    return keep.join("|");
  };
  return (
    <View testID={`hcol-${slug(props.panes[0] ?? "x")}`} class="flex-1 flex-col" onLayout={(e) => height.set(e.bounds.size.height)}>
      <If when={open()} else={<HostSplit ctx={props.ctx} node={props.node} />}>
        {(keep) => (
          <Each of={props.panes}>
            {(id) => (
              <View class={keep().split("|").includes(id()) ? "flex-1 flex-col border-b border-hairline" : "h-7 flex-col border-b border-hairline"}>
                <HostPane ctx={props.ctx} pane={id()} collapsed={!keep().split("|").includes(id())} />
              </View>
            )}
          </Each>
        )}
      </If>
    </View>
  );
}

function HostNode(props: { ctx: TreeCtx; node: LayoutNode; inColumn?: boolean }): JSX.Element {
  const col = () => (props.inColumn || props.node.type !== "split" ? null : columnPanes(props.node));
  return (
    <If when={col() && col()!.length > 1 ? col() : null} else={<HostSplit ctx={props.ctx} node={props.node} inColumn={props.inColumn} />}>
      {(ids) => <HostColumn ctx={props.ctx} node={props.node} panes={ids()} />}
    </If>
  );
}

/** One node of the host's tree: a pane, or a resizable split of two subtrees. */
function HostSplit(props: { ctx: TreeCtx; node: LayoutNode; inColumn?: boolean }): JSX.Element {
  const ctx = props.ctx;
  /** Inside a column (HostColumn handles its height): its down-splits stay plain splits. */
  const inColumn = () => props.inColumn || columnPanes(props.node) !== null;
  const ratio = () => clamp(props.node.ratio ?? 0.5);
  /** The user's drag, until the host answers. */
  const local = signal<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onResize = (sizes: number[]) => {
    const [a, b] = sizes;
    if (!(a > 0 && b > 0)) return;
    const r = clamp(a / (a + b));
    local.set(r);
    const target = resizeTarget(props.node);
    if (!target || !ctx.store.canAct()) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void ctx.store
        .splitResize(target.pane, clamp(target.share(r)))
        .catch(() => {})
        .finally(() => local.set(null));
    }, RESIZE_DEBOUNCE_MS);
  };
  const share = () => local() ?? ratio();
  const dir = () => (props.node.direction === "down" ? "vertical" : "horizontal");
  return (
    <If
      when={props.node.type === "split"}
      else={
        <If when={props.node.pane}>
          {(p) => (
            <Each of={[p()]}>
              {(id) => <HostPane ctx={ctx} pane={id()} />}
            </Each>
          )}
        </If>
      }
    >
      <ResizablePanelGroup
        testID={`hsplit-${slug(treeOrder(props.node)[0] ?? "x")}`}
        axis={dir()}
        disabled={!ctx.store.canAct()}
        tooltip={ctx.store.canAct() ? undefined : <Tip text={READ_ONLY_TIP} />}
        handleClass="bg-hairline"
        handleAccessibilityLabel="Resize host split"
        onResize={(e) => onResize(e.sizes)}
      >
        <Each of={props.node.children ?? []} key={(c, i) => `${i}:${shapeOf(c)}`}>
          {(c, i) => (
            <ResizablePanel size={Math.round((i() === 0 ? share() : 1 - share()) * 1000)} minSize={120}>
              <HostNode ctx={ctx} node={c()} inColumn={inColumn() && c().type === "split"} />
            </ResizablePanel>
          )}
        </Each>
      </ResizablePanelGroup>
    </If>
  );
}

/** The active host tab: its split tree, the zoomed pane alone, or its panes side by side (no layout). */
export function HostTabView(props: { store: Store; nav: Nav; shell: ShellApi; tab: string }) {
  const s = props.store;
  const failed = signal(false);
  const layout = () => s.layouts()[props.tab] ?? null;
  // Load the tree when it is not known yet (layout events keep it current).
  effect(() => {
    const tab = props.tab;
    if (untracked(() => s.layouts()[tab])) return;
    void s.loadLayout(tab).then((l) => failed.set(l === null));
  });
  // The mirror tab's items follow the host's panes (tree order), so the
  // selection, toolbar and inspector name a pane of this tab.
  effect(() => {
    const ids = tabPanes(s, props.tab);
    const panes = s.panes();
    const items = ids.map((id) => paneItem(s, panes.find((p) => p.id === id), id));
    const tab = props.tab;
    queueMicrotask(() => props.nav.syncHost(tab, items));
  });
  const ctx: TreeCtx = { store: s, shell: props.shell, nav: props.nav, layout: () => layout()! };
  return (
    <View testID="host-tab-view" class="flex-1 flex-col">
      <If
        when={layout()}
        else={
          <If when={failed()} else={<Text class={`m-4 ${TEXT_SIZE.sm} text-muted-foreground`}>Loading layout…</Text>}>
            <View testID="host-flat" class="flex-1 flex-row">
              <Each of={tabPanes(s, props.tab)}>
                {(id) => (
                  <View class="flex-1 flex-col border-r border-hairline">
                    <HostPane ctx={{ ...ctx, layout: () => ({ tab: props.tab, panes: [], root: { type: "split" } }) }} pane={id()} />
                  </View>
                )}
              </Each>
            </View>
          </If>
        }
      >
        {(l) => (
          <If when={l().zoomed && l().panes.includes(l().zoomed!) ? l().zoomed : null} else={<HostRoot ctx={ctx} />}>
            {(z) => (
              <Each of={[z()]}>
                {(id) => <HostPane ctx={ctx} pane={id()} />}
              </Each>
            )}
          </If>
        )}
      </If>
    </View>
  );
}

/** The root node, remade only when the tree's structure changes. */
function HostRoot(props: { ctx: TreeCtx }) {
  return (
    <Each of={[props.ctx.layout().root]} key={(n) => shapeOf(n)}>
      {(n) => <HostNode ctx={props.ctx} node={n()} />}
    </Each>
  );
}

// Host tabs (0.48): the candi tabs of the connected machine, each drawn with
// the host's own split tree (layout_get: direction, ratio, zoomed pane).
// Dragging a divider resizes the host split (split_resize, debounced); a tab
// is renamed (tab_rename) and reordered by dragging (tab_move). Live through
// the store: layout.changed reloads the tree, tab.moved / tab.renamed re-run
// tab_list. Read-only disables the edits with a tooltip. A 0.47 host lists no
// layout_get: the host tabs are hidden and the app's flat tabs stay.
import { effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton, ResizablePanel, ResizablePanelGroup, Tab as BaseTab } from "nsh/base";
import type { LayoutInfo, LayoutNode, Pane, Store, Tab } from "../store";
import type { NavItem, ShellApi } from "../screens";
import { ConfirmDialog, resolveAgentStatus, StatusIndicator, TEXT_SIZE, TONE_TEXT, v3Status, V3_RADIUS, worstStatus, type ConfirmSpec, type V3Status } from "../ui";
import type { Nav } from "./nav";
import { ScreenHost } from "./ScreenHost";

/** Test-ID-safe form of a host id (`w1:t1` → `w1-t1`). */
export const slug = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "-");

/** The host lists layout_get (or has not said yet): host tabs show. */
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

/** The host-tab section of the tab strip. */
export function HostTabs(props: { store: Store; nav: Nav }) {
  const dialog = signal<ConfirmSpec | null>(null);
  const canEdit = () => props.store.canAct();
  const tabs = () => props.store.tabs();
  const many = () => new Set(tabs().map((t) => t.workspace ?? "")).size > 1;
  const wsLabel = (t: Tab) => props.store.workspaces().find((w) => w.id === t.workspace)?.label ?? t.workspace ?? "";

  const open = (t: Tab) => {
    const ids = tabPanes(props.store, t.id);
    const panes = props.store.panes();
    const focus = ids.indexOf(props.store.layouts()[t.id]?.focused_pane ?? "");
    props.nav.openHost(t.id, ids.map((id) => paneItem(props.store, panes.find((p) => p.id === id), id)), Math.max(0, focus));
  };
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
      <Each of={tabs()} key={(t) => t.id}>
        {(t) => (
          <View
            testID={`htab-drop-${slug(t().id)}`}
            dragValue={canEdit() ? { hostTab: t().id } : undefined}
            canDrop={(v) => canEdit() && sameWs(v, t())}
            onDrop={(e) => move((e.value as { hostTab: string }).hostTab, t())}
            class={`data-drag-over:bg-primary/20 ${V3_RADIUS.row}`}
          >
            <BaseTab
              testID={`htab-${slug(t().id)}`}
              selected={props.nav.activeHost() === t().id}
              onPress={() => open(t())}
              accessibilityLabel={`Host tab ${many() ? `${wsLabel(t())} › ` : ""}${tabLabel(t())}`}
              class={`group h-7 max-w-[220px] flex-row items-center gap-2 px-2.5 ${V3_RADIUS.row} ${props.nav.activeHost() === t().id ? "bg-raised" : "hover:bg-surface"}`}
            >
              <Text class={`font-sans text-[13px] leading-[18px] line-clamp-1 ${props.nav.activeHost() === t().id ? "font-medium text-strong" : "text-muted-foreground"}`}>
                {many() ? `${wsLabel(t())} · ${tabLabel(t())}` : tabLabel(t())}
              </Text>
              <If when={tabState(props.store, t().id) !== "idle"}>
                <StatusIndicator testID={`htab-status-${slug(t().id)}`} status={tabState(props.store, t().id)} showIdle={false} />
              </If>
              <If when={props.nav.activeHost() === t().id}>
                <BaseButton
                  testID={`htab-rename-${slug(t().id)}`}
                  accessibilityLabel="Rename tab on host"
                  disabled={!canEdit()}
                  tooltip={canEdit() ? undefined : <Tip text={READ_ONLY_TIP} />}
                  onPress={() => rename(t())}
                  class="h-4 w-4 items-center justify-center rounded-sm hover:bg-surface1 disabled:opacity-40"
                >
                  <Text class={`${TEXT_SIZE.xs} text-muted-foreground`}>✎</Text>
                </BaseButton>
              </If>
            </BaseTab>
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

function HostPane(props: { ctx: TreeCtx; pane: string }) {
  const s = props.ctx.store;
  const pane = () => s.panes().find((p) => p.id === props.pane);
  const item = () => paneItem(s, pane(), props.pane);
  const focused = () => props.ctx.nav.selection()?.kind === "agent" && (props.ctx.nav.selection() as { pane?: string | null }).pane === props.pane;
  const zoomed = () => props.ctx.layout().zoomed === props.pane;
  return (
    <View testID={`hpane-${slug(props.pane)}`} class="flex-1 flex-col">
      <BaseButton
        testID={`hpane-header-${slug(props.pane)}`}
        accessibilityLabel={item().kind === "agent" ? (item() as { name: string }).name : props.pane}
        onPress={() => {
          const i = props.ctx.nav.activeTab()?.items.findIndex((x) => x.kind === "agent" && x.pane === props.pane) ?? -1;
          if (i >= 0) props.ctx.nav.focusIndex(i);
        }}
        class={`h-7 flex-row items-center gap-1.5 border-b border-hairline px-2 ${focused() ? "bg-surface" : ""}`}
      >
        <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[pane()?.agent ? "info" : "muted"]}`}>{pane()?.agent ? "◆" : "$"}</Text>
        <Text class={`flex-1 ${TEXT_SIZE.sm} text-foreground line-clamp-1`}>{(item() as { name: string }).name}</Text>
        <If when={zoomed()}>
          <Text testID={`hpane-zoomed-${slug(props.pane)}`} class={`font-mono ${TEXT_SIZE.xs} text-warn`}>⤢ zoomed</Text>
        </If>
        <Text class={`font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{props.pane}</Text>
      </BaseButton>
      <View class="flex-1 flex-col">
        <Each of={[item()]} key={(i) => (i.kind === "agent" ? `${i.name}|${i.pane}` : i.kind)}>
          {(i) => <ScreenHost store={s} shell={props.ctx.shell} item={i()} />}
        </Each>
      </View>
    </View>
  );
}

function HostNode(props: { ctx: TreeCtx; node: LayoutNode }): JSX.Element {
  const ctx = props.ctx;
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
              <HostNode ctx={ctx} node={c()} />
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

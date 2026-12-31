// Inbox (docs/design/README.md §5.1 desktop, §6.1 mobile): every agent on the
// connected machine, grouped pinned > needs you > awaiting approval > working >
// done > idle; unread dots; desktop hover actions, mobile swipe actions; a tap
// or click opens the pane. Toasts for agents that start needing you or finish
// (§4.8), and the needs-you count on the app badge.
import { cleanup, effect, Notifications, Scroll, signal, Text, untracked, View, type Signal } from "nsh";
import { Toast as BaseToast, ToastStack } from "nsh/base";
import type { Store } from "../../store";
import { Badge, Button, EmptyState, Mono, TEXT_SIZE, TONE_BORDER, TONE_TEXT, type Tone } from "../../ui";
import { itemLabel, type ScreenProps, type ShellApi } from "../types";
import { DesktopRow, MobileRow } from "./InboxRow";
import {
  BUCKET_LABEL,
  type Bucket,
  groupRows,
  inboxCounts,
  inboxRows,
  isNeedsYou,
  markAllRead,
  observeStatuses,
  paneOf,
} from "./model";

export * from "./model";
export { DesktopRow, MobileRow, SWIPE_LONG, SWIPE_SHORT, openRow, rowMenu } from "./InboxRow";

/** How long a toast stays (ms), and how many show at once (§4.8). */
export const TOAST_MS = 6000;
export const TOAST_MAX = 3;

interface InboxToast {
  id: number;
  agent: string;
  title: string;
  glyph: string;
  tone: Tone;
}

let toastSeq = 0;

/** Watches statuses: records changes, raises toasts, keeps panes polled and the app badge current. */
function useInboxEffects(store: Store, toasts: Signal<InboxToast[]>) {
  effect(() => {
    store.agents();
    store.panes();
    const changed = observeStatuses(store);
    if (changed.length === 0) return;
    untracked(() => {
      const visible = store.visiblePanes();
      const fresh: InboxToast[] = [];
      for (const c of changed) {
        const pane = paneOf(store, c.name);
        if (pane && visible.includes(pane.id)) continue; // already on screen
        const needs = isNeedsYou(c.status);
        fresh.push({
          id: ++toastSeq,
          agent: c.name,
          title: needs ? `${c.name} needs you` : `${c.name} finished`,
          glyph: needs ? "●" : "✔",
          tone: needs ? "error" : "ok",
        });
      }
      if (fresh.length === 0) return;
      toasts.set([...toasts(), ...fresh].slice(-TOAST_MAX));
      for (const t of fresh) setTimeout(() => toasts.set(toasts().filter((x) => x.id !== t.id)), TOAST_MS);
    });
  });

  // Line 2 shows the last output line: poll the agents' panes (1 Hz while hidden).
  effect(() => {
    const ids = store
      .panes()
      .filter((p) => p.agent)
      .map((p) => p.id);
    const stops = untracked(() => ids.map((id) => store.watchPane(id)));
    cleanup(() => stops.forEach((s) => s()));
  });

  // The needs-you count on the dock / launcher badge (§4.8).
  effect(() => {
    const n = inboxCounts(store).needs;
    try {
      void Notifications.setBadge(n).catch(() => {});
    } catch {
      // no notifications capability on this platform
    }
  });
}

function ToastLayer(props: { store: Store; shell: ShellApi; toasts: Signal<InboxToast[]> }) {
  const dismiss = (id: number) => props.toasts.set(props.toasts().filter((t) => t.id !== id));
  const mobile = () => props.shell.layout() === "mobile";
  return (
    <ToastStack
      testID="inbox-toasts"
      placement={mobile() ? "topCenter" : "topRight"}
      onCancel={() => props.toasts.set(props.toasts().slice(0, -1))}
      class={`absolute top-3 ${mobile() ? "left-3 right-3" : "right-3 w-80"}`}
    >
      <Each of={props.toasts()}>
        {(t) => (
          <BaseToast
            testID={`inbox-toast-${t().agent}`}
            accessibilityLabel={t().title}
            swipeDirection={mobile() ? "up" : "right"}
            onDismissRequest={() => dismiss(t().id)}
            class={`flex-row items-center gap-2 rounded-(--radius) border bg-popover p-3 shadow-md ${TONE_BORDER[t().tone]}`}
          >
            <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[t().tone]}`}>{t().glyph}</Text>
            <Text class={`flex-1 font-mono ${TEXT_SIZE.sm} font-semibold text-popover-foreground`}>{t().title}</Text>
            <Button
              testID={`inbox-toast-${t().agent}-open`}
              label="Open"
              size="sm"
              variant="outline"
              onPress={() => {
                dismiss(t().id);
                props.shell.open({ kind: "agent", name: t().agent, pane: paneOf(props.store, t().agent)?.id ?? null });
              }}
            />
            <Button testID={`inbox-toast-${t().agent}-close`} label="×" size="sm" variant="ghost" onPress={() => dismiss(t().id)} />
          </BaseToast>
        )}
      </Each>
    </ToastStack>
  );
}

function SectionHeader(props: { bucket: Bucket; count: number; collapsed: boolean; onToggle: () => void; mobile: boolean }) {
  return (
    <View
      testID={`inbox-section-${props.bucket}`}
      role="button"
      accessibilityLabel={`${BUCKET_LABEL[props.bucket]} ${props.count}`}
      onPress={props.onToggle}
      class={`flex-row items-center gap-2 bg-muted px-4 ${props.mobile ? "h-8" : "h-7"}`}
    >
      <Mono size="2xs" tone={props.bucket === "needs" ? "error" : props.bucket === "approval" ? "review" : "muted"} bold>
        {`${BUCKET_LABEL[props.bucket]} · ${props.count}`}
      </Mono>
      <View class="flex-1" />
      <Mono size="2xs" tone="muted">{props.collapsed ? "▸" : "▾"}</Mono>
    </View>
  );
}

/** Inbox: every agent that needs you, sorted by urgency (§5.1, §6.1). */
export function InboxScreen(props: ScreenProps) {
  const store = props.store;
  const toasts = signal<InboxToast[]>([]);
  const collapsed = signal<Bucket[]>([]);
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 30000);
  cleanup(() => clearInterval(timer));
  useInboxEffects(store, toasts);

  const mobile = () => props.shell.layout() === "mobile";
  const rows = () => inboxRows(store);
  const groups = () => groupRows(rows());
  const counts = () => inboxCounts(store);
  const firstKey = () => rows()[0]?.key ?? "";
  const toggle = (b: Bucket) =>
    collapsed.set(collapsed().includes(b) ? collapsed().filter((x) => x !== b) : [...collapsed(), b]);
  const anyUnread = () => rows().some((r) => r.unread);

  return (
    <View testID="screen-inbox" class="flex-1 flex-col bg-background">
      <View testID="inbox-header" class={`flex-row items-center gap-2 border-b border-border px-4 ${mobile() ? "h-12" : "h-10"}`}>
        <Mono size={mobile() ? "lg" : "base"} bold>{itemLabel(props.item)}</Mono>
        <If when={counts().needs > 0}>
          <Badge testID="inbox-count-needs" label={`● ${counts().needs}`} tone="error" />
        </If>
        <If when={counts().done > 0}>
          <Badge testID="inbox-count-done" label={`✔ ${counts().done}`} tone="ok" />
        </If>
        <View class="flex-1" />
        <If when={store.conn().machine}>
          <Badge testID="inbox-machine" label={store.conn().machine!} tone="muted" variant="outline" />
        </If>
        <If when={anyUnread()}>
          <Button testID="inbox-mark-all" label="✓ All" size="sm" variant="ghost" onPress={() => markAllRead(store)} />
        </If>
        <If when={!mobile()}>
          <Button testID="inbox-search" label="⌕" size="sm" variant="ghost" onPress={() => props.shell.openPalette()} />
        </If>
      </View>
      <If
        when={rows().length > 0}
        else={
          <If
            when={store.online()}
            else={
              <EmptyState
                testID="inbox-empty"
                glyph="⌂"
                title="No agents yet"
                message="Connect or pair a machine to see its agents."
                actionLabel="Pair a machine"
                onAction={() => props.shell.open({ kind: "view", view: "machines" })}
              />
            }
          >
            <EmptyState testID="inbox-empty" glyph="●" title="Nothing needs you." message="No agents in this project." />
          </If>
        }
      >
        <If when={counts().needs === 0 && counts().approval === 0}>
          <View testID="inbox-calm" class="flex-row items-center gap-2 px-4 py-2">
            <Mono size="sm" tone="ok">✔</Mono>
            <Mono size="sm" tone="muted">{`Nothing needs you. ${counts().working} working.`}</Mono>
          </View>
        </If>
        <Scroll testID="inbox-list" class="flex-1">
          <Each of={groups()}>
            {(g) => (
              <View class="flex-col">
                <SectionHeader
                  bucket={g().bucket}
                  count={g().rows.length}
                  collapsed={collapsed().includes(g().bucket)}
                  onToggle={() => toggle(g().bucket)}
                  mobile={mobile()}
                />
                <If when={!collapsed().includes(g().bucket)}>
                  <Each of={g().rows}>
                    {(r) => (
                      <If
                        when={mobile()}
                        else={<DesktopRow store={store} shell={props.shell} row={r()} first={r().key === firstKey()} now={now()} />}
                      >
                        <MobileRow store={store} shell={props.shell} row={r()} first={r().key === firstKey()} now={now()} />
                      </If>
                    )}
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <ToastLayer store={store} shell={props.shell} toasts={toasts} />
    </View>
  );
}

/** Activity feed (§5.2). */
export function ActivityScreen(props: ScreenProps) {
  return <EmptyState testID="screen-activity" glyph="⟳" title={itemLabel(props.item)} message="Activity: the event feed (§5.2)." />;
}


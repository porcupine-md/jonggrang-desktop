// Inbox (docs/design/README.md §5.1 desktop, §6.1 mobile): every agent on the
// connected machine, grouped pinned > needs you > awaiting approval > working >
// done > idle; unread dots; desktop hover actions, mobile swipe actions; a tap
// or click opens the pane, and the needs-you count on the app badge (§4.8).
// Needs-you / done toasts are the shell's (shell/Toasts.tsx), app-wide.
import { cleanup, effect, Notifications, Scroll, signal, untracked, View } from "nsh";
import type { Store } from "../../store";
import { Badge, Button, EmptyState, Mono } from "../../ui";
import { itemLabel, type ScreenProps, type ShellApi } from "../types";
import { DesktopRow, MobileRow } from "./InboxRow";
import {
  BUCKET_LABEL,
  type Bucket,
  groupRows,
  inboxCounts,
  inboxRows,
  inboxState,
  markAllRead,
} from "./model";

export * from "./model";
export { DesktopRow, MobileRow, SWIPE_LONG, SWIPE_SHORT, openRow, rowMenu } from "./InboxRow";

/** Keeps the agents' panes polled and the app badge current. Toasts live in the shell (shell/Toasts.tsx). */
function useInboxEffects(store: Store) {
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

/** Control-mode actions waiting for a confirm in candi on the host: the store seeds
 * them on connect (pending_confirms) and follows host.confirm_* after that. */
function HostConfirms(props: { store: Store }) {
  const host = () => props.store.conn().machine ?? "the host";
  return (
    <If when={props.store.confirms().length > 0}>
      <View testID="inbox-confirms" class="flex-col border-b border-border bg-status-warn/20 px-4 py-1">
        <Each of={props.store.confirms()}>
          {(c) => (
            <View testID={`inbox-confirm-${c().id}`} class="h-7 flex-row items-center gap-2">
              <Mono size="sm" tone="warn">◔</Mono>
              <Mono size="xs" tone="text" truncate class="flex-1">
                {`Waiting for confirm on ${host()}: ${c().tool}${c().why ? ` — ${c().why}` : ""}`}
              </Mono>
              <If when={c().client}>
                <Mono size="2xs" tone="muted">{c().client!}</Mono>
              </If>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

/** The host's notify toasts nobody marked seen (host.notify; host.seen clears them). */
function HostNotices(props: { store: Store }) {
  const st = inboxState(props.store);
  const fresh = () => st.notices().filter((n) => !n.seen);
  const dismiss = () => {
    st.notices.set(st.notices().map((n) => (n.seen ? n : { ...n, seen: true })));
    if (props.store.online() && props.store.supports("mark_seen")) void props.store.markSeenHost({ notifications: true }).catch(() => {});
  };
  return (
    <If when={fresh().length > 0}>
      <View testID="inbox-notices" class="flex-col border-b border-border px-4 py-1">
        <Each of={fresh()}>
          {(n) => (
            <View class="h-7 flex-row items-center gap-2">
              <Mono size="sm" tone="info">•</Mono>
              <Mono testID="inbox-notice" size="xs" tone="text" truncate class="flex-1">
                {n().body ? `${n().title} — ${n().body}` : n().title}
              </Mono>
            </View>
          )}
        </Each>
        <View class="flex-row">
          <View class="flex-1" />
          <Button testID="inbox-notices-dismiss" label="✓ Dismiss" size="sm" variant="ghost" onPress={dismiss} />
        </View>
      </View>
    </If>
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
  const collapsed = signal<Bucket[]>([]);
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 30000);
  cleanup(() => clearInterval(timer));
  useInboxEffects(store);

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
      <HostConfirms store={store} />
      <HostNotices store={store} />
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
    </View>
  );
}


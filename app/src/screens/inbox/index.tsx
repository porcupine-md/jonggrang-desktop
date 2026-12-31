// Inbox v3 (design/previews/v3/desktop-inbox.png): a large "Inbox" title with
// "machine · scope · N agents" and Mark all read, then grouped inset cards —
// Needs you / Failed / Done / Working (Idle collapsed). The top needs-you row
// expands with its question and Yes / No / Open pane. Desktop shows the selected
// agent's pane at the right (the panes screen); mobile uses the same cards with
// a large title and "Jump to…". Toasts are the shell's (shell/Toasts.tsx).
import { cleanup, effect, Notifications, Scroll, signal, untracked, View } from "nsh";
import type { HostConfirm, Store } from "../../store";
import { ActionButton, Banner, EmptyState, Icon, InsetCard, Label, LetterAvatar, RoundButton, StatusIndicator } from "../../ui";
import { AgentScreen } from "../panes";
import type { NavItem, ScreenProps } from "../types";
import { Row } from "./InboxRow";
import {
  BUCKET_LABEL,
  BUCKET_ORDER,
  type Bucket,
  type InboxRow,
  ageLabel,
  inboxRows,
  inboxState,
  markAllRead,
  inboxCounts,
  projectName,
} from "./model";

export * from "./model";
export { Row, SWIPE_LONG, SWIPE_SHORT, approve, asksYesNo, openRow, rowId, rowMenu, sendEsc, waitLabel } from "./InboxRow";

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

/** `58s left`, `4m left`; "" without a timeout. */
export function leftLabel(until: number | null, now: number): string {
  if (!until) return "";
  const s = Math.max(0, Math.round((until - now) / 1000));
  return s < 60 ? `${s}s left` : `${Math.round(s / 60)}m left`;
}

/** A control-mode action waiting for a confirm in candi on the host (store.confirms:
 * seeded on connect from pending_confirms, then host.confirm_*). Shown in Needs you. */
function ConfirmRow(props: { store: Store; c: HostConfirm; last: boolean; now: number; mobile: boolean }) {
  const host = () => props.store.conn().machine ?? "the host";
  const project = () => projectName(props.store);
  const c = () => props.c;
  // HostConfirm carries no start time: age it from when this row first showed (keyed by id).
  const shownAt = Date.now();
  const line = () =>
    [`Waiting for confirm on ${host()}: ${c().tool}${c().why ? ` — ${c().why}` : ""}`, c().client ? `from ${c().client}` : "", leftLabel(c().until, props.now)]
      .filter(Boolean)
      .join(" · ");
  return (
    <View
      testID={`inbox-confirm-${c().id}`}
      accessibilityLabel={line()}
      class={`min-h-[52px] flex-row items-center gap-3 px-4 py-2 ${props.last ? "" : "border-b border-hairline"}`}
    >
      <LetterAvatar name={project() ?? host()} size={28} />
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-1.5">
          <If when={project()}>
            <Label tone="strong" class="font-bold">{project()!}</Label>
          </If>
          <Label class={`flex-1 ${props.mobile ? "line-clamp-2" : ""}`} tone="strong" medium truncate={!props.mobile}>{`Host confirm: ${c().tool}`}</Label>
        </View>
        <Label size="sm" tone="muted" truncate>{line()}</Label>
      </View>
      <StatusIndicator status="needs-you" />
      <Label testID={`inbox-confirm-${c().id}-age`} class="min-w-[28px] text-right" size="sm" tone="faint">{ageLabel(shownAt, props.now)}</Label>
      <Label tone="faint">›</Label>
    </View>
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
      <View testID="inbox-notices" class="flex-col gap-1.5">
        <Each of={fresh()} key={(n) => n.key}>
          {(n) => <Banner testID="inbox-notice" tone="blue" title={n().title} message={n().body ?? undefined} />}
        </Each>
        <View class="flex-row justify-end">
          <ActionButton testID="inbox-notices-dismiss" label="Dismiss" kind="ghost" size="sm" onPress={dismiss} />
        </View>
      </View>
    </If>
  );
}

/** A group's header: "Needs you  2"; press toggles the card. */
function GroupHeader(props: { bucket: Bucket; count: number; collapsed: boolean; onToggle: () => void }) {
  return (
    <View
      testID={`inbox-section-${props.bucket}`}
      role="button"
      accessibilityLabel={`${BUCKET_LABEL[props.bucket]} ${props.count}`}
      onPress={props.onToggle}
      class="h-7 flex-row items-center gap-2 px-1"
    >
      <Label tone="muted" medium>{BUCKET_LABEL[props.bucket]}</Label>
      <Label testID={`inbox-section-${props.bucket}-count`} size="sm" tone="faint">{String(props.count)}</Label>
      <View class="flex-1" />
      <If when={props.collapsed}>
        <Label size="sm" tone="faint">Show</Label>
      </If>
    </View>
  );
}

interface Group {
  bucket: Bucket;
  rows: InboxRow[];
}

/** Inbox: every agent on the machine, grouped by what it needs from you. */
export function InboxScreen(props: ScreenProps) {
  const store = props.store;
  // Idle starts collapsed; the user toggles any card.
  const collapsed = signal<Bucket[]>(["idle"]);
  const selected = signal<string | null>(null);
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 30000);
  cleanup(() => clearInterval(timer));
  useInboxEffects(store);

  const mobile = () => props.shell.layout() === "mobile";
  const split = () => props.shell.layout() === "desktop";
  const rows = () => inboxRows(store);
  const confirms = () => store.confirms();
  const groups = (): Group[] =>
    BUCKET_ORDER.map((bucket) => ({ bucket, rows: rows().filter((r) => r.bucket === bucket) })).filter(
      (g) => g.rows.length > 0 || (g.bucket === "needs" && confirms().length > 0),
    );
  const counts = () => inboxCounts(store);
  const toggle = (b: Bucket) =>
    collapsed.set(collapsed().includes(b) ? collapsed().filter((x) => x !== b) : [...collapsed(), b]);
  const anyUnread = () => rows().some((r) => r.unread);
  /** The row the top needs-you card expands: the first needs-you agent with a pane. */
  const expandedKey = () => rows().find((r) => r.bucket === "needs" && r.kind === "agent" && r.pane)?.key ?? "";
  /** The selected row (desktop split): the user's pick, else the first agent row. */
  const selectedRow = (): InboxRow | null => {
    const all = rows();
    return all.find((r) => r.key === selected()) ?? all.find((r) => r.kind === "agent") ?? null;
  };
  /** The agent whose pane shows at the right (a task row shows its assignee). */
  const paneItem = (): NavItem | null => {
    const r = selectedRow();
    if (!r) return null;
    const agent = r.kind === "agent" ? r : rows().find((x) => x.kind === "agent" && x.name === r.approvalTask?.assignee);
    if (!agent) return null;
    return { kind: "agent", name: agent.name, pane: agent.pane?.id ?? null, project: agent.project, machine: agent.machine };
  };
  const paneKey = () => {
    const i = paneItem();
    return i && i.kind === "agent" ? `${i.name}|${i.pane ?? ""}` : "";
  };
  const subtitle = () =>
    [store.conn().machine ?? "", projectName(store) ?? "all projects", `${store.agents().length} agents`].filter(Boolean).join(" · ");
  const calm = () => counts().needs === 0 && confirms().length === 0;

  const list = (
    <View testID="inbox-list-pane" class={`flex-1 flex-col ${split() ? "border-r border-hairline" : ""}`}>
      <View testID="inbox-header" class={`flex-col gap-1 px-6 ${mobile() ? "pt-2 pb-3 px-4" : "pt-5 pb-3"}`}>
        {/* One line: the large title and (phone) the settings gear beside it, as on Machines.
            On the phone "Mark all read" is a small text button on the subtitle line. */}
        <View class={`flex-row gap-2 ${mobile() ? "min-h-10 items-center" : "items-end"}`}>
          <Label testID="inbox-title" size={mobile() ? "title" : "xl"} tone="strong" class="flex-1">Inbox</Label>
          <If when={!mobile() && anyUnread()}>
            <ActionButton testID="inbox-mark-all" label="Mark all read" kind="ghost" size="md" onPress={() => markAllRead(store)} />
          </If>
          <If when={mobile() && props.shell.openSettings}>
            <RoundButton testID="mobile-settings" label="Settings" onPress={() => props.shell.openSettings?.()}>
              <Icon name="gear" tone="text" />
            </RoundButton>
          </If>
        </View>
        <View class="min-h-[22px] flex-row items-center gap-2">
          <Label testID="inbox-subtitle" class="flex-1" size="sm" tone="muted" truncate>{subtitle()}</Label>
          <If when={mobile() && anyUnread()}>
            <ActionButton testID="inbox-mark-all" label="Mark all read" kind="ghost" size="sm" onPress={() => markAllRead(store)} />
          </If>
        </View>
        <If when={mobile()}>
          <View
            testID="inbox-search"
            role="button"
            accessibilityLabel="Jump to…"
            onPress={() => props.shell.openPalette()}
            class="mt-2 h-9 flex-row items-center gap-2 rounded-[6px] bg-surface px-3"
          >
            <Icon name="search" tone="faint" />
            <Label tone="faint">Jump to…</Label>
          </View>
        </If>
      </View>
      <If
        when={rows().length > 0 || confirms().length > 0}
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
        <Scroll testID="inbox-list" class="flex-1">
          <View class={`flex-col gap-4 pb-6 ${mobile() ? "px-4" : "px-6"}`}>
            <HostNotices store={store} />
            <If when={calm()}>
              <Label testID="inbox-calm" size="sm" tone="muted">{`Nothing needs you. ${counts().working} working.`}</Label>
            </If>
            <Each of={groups()} key={(g) => g.bucket}>
              {(g) => (
                <View class="flex-col gap-1">
                  <GroupHeader
                    bucket={g().bucket}
                    count={g().rows.length + (g().bucket === "needs" ? confirms().length : 0)}
                    collapsed={collapsed().includes(g().bucket)}
                    onToggle={() => toggle(g().bucket)}
                  />
                  <If when={!collapsed().includes(g().bucket)}>
                    <InsetCard testID={`inbox-card-${g().bucket}`}>
                      <Each of={g().rows} key={(r) => r.key}>
                        {(r, i) => (
                          <Row
                            store={store}
                            shell={props.shell}
                            row={r()}
                            mobile={mobile()}
                            selected={split() && selectedRow()?.key === r().key}
                            expanded={r().key === expandedKey()}
                            last={i() === g().rows.length - 1 && (g().bucket !== "needs" || confirms().length === 0)}
                            onSelect={split() ? (row) => selected.set(row.key) : undefined}
                            now={now()}
                          />
                        )}
                      </Each>
                      <If when={g().bucket === "needs" && confirms().length > 0}>
                        <View testID="inbox-confirms" class="flex-col">
                          <Each of={confirms()} key={(c) => c.id}>
                            {(c, i) => <ConfirmRow store={store} c={c()} last={i() === confirms().length - 1} now={now()} mobile={mobile()} />}
                          </Each>
                        </View>
                      </If>
                    </InsetCard>
                  </If>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </If>
    </View>
  );

  return (
    <View testID="screen-inbox" class="flex-1 flex-row bg-background">
      {list}
      <If when={split()}>
        <View testID="inbox-pane" class="flex-1 flex-col">
          <Each of={paneKey() ? [paneKey()] : []}>
            {() => <AgentScreen store={store} shell={props.shell} item={paneItem()!} />}
          </Each>
        </View>
      </If>
    </View>
  );
}

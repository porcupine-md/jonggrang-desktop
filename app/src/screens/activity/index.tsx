// Activity (docs/design/README.md §5.2): a reverse-chronological feed of what
// happened (agent status changes, task.*, review.*, lease.*, pane / process
// events, host notify and confirms, ci.*), grouped by day, filtered by kind,
// agent and project. Noisy pane events merge into one row (model.ts coalesce);
// the Panes chip is off by default. A click opens the agent's pane or the
// task (Board + task detail). History: since connect + `report` (⛔ G8),
// loaded on first open.
import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Badge, Button, EmptyState, Menu, Mono, TEXT_SIZE, TONE_TEXT, type MenuEntry } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";
import {
  activityFeed,
  clock,
  DEFAULT_KINDS,
  distinct,
  FEED_KINDS,
  type FeedItem,
  type FeedKind,
  filterItems,
  groupByDay,
} from "./model";

export * from "./model";

const ALL = "__all__";

/** Opens what a row is about: the agent's pane, else the task on its Board. */
export function openItem(props: ScreenProps, item: FeedItem): void {
  const { store, shell } = props;
  if (item.agent && (item.pane || item.kind === "agent")) {
    shell.open({ kind: "agent", name: item.agent, pane: item.pane, project: item.project, machine: store.conn().machine });
    return;
  }
  if (item.task) {
    shell.open({ kind: "view", view: "board", project: item.project });
    void store.openTask(item.task).catch(() => {});
    return;
  }
  if (item.agent) shell.open({ kind: "agent", name: item.agent, pane: null, project: item.project, machine: store.conn().machine });
}

function FeedRow(props: { item: FeedItem; mobile: boolean; onPress: () => void }) {
  const i = () => props.item;
  return (
    <View
      testID={`activity-row-${i().id}`}
      role="button"
      accessibilityLabel={i().text}
      onPress={props.onPress}
      class={`flex-row items-center gap-3 px-4 hover:bg-accent ${props.mobile ? "h-11" : "h-7"}`}
    >
      <Mono size="xs" tone="muted">{clock(i().at)}</Mono>
      <Text accessibilityLabel={i().kind} class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[i().tone]}`}>{i().glyph}</Text>
      <Mono size="sm" truncate class="flex-1">{i().text}</Mono>
      <If when={i().project && !props.mobile}>
        <Mono size="xs" tone="muted">{i().project!}</Mono>
      </If>
      <Mono size="xs" tone="muted">›</Mono>
    </View>
  );
}

/** Activity feed (§5.2). */
export function ActivityScreen(props: ScreenProps) {
  const store = props.store;
  const feed = activityFeed(store);
  const kinds = signal<FeedKind[]>([...DEFAULT_KINDS]);
  const agent = signal<string | null>(null);
  const project = signal<string | null>(props.item.kind === "view" ? (props.item.project ?? null) : null);
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 60000);
  cleanup(() => clearInterval(timer));
  void feed.loadHistory();
  // On screen: every item is seen (clears the sidebar's unread dot).
  effect(() => {
    feed.items();
    untracked(feed.markSeen);
  });

  const mobile = () => props.shell.layout() === "mobile";
  const visible = () => filterItems(feed.items(), { kinds: kinds(), agent: agent(), project: project() });
  const groups = () => groupByDay(visible(), now());
  const toggleKind = (k: FeedKind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  const sameKinds = (a: FeedKind[], b: FeedKind[]) => a.length === b.length && a.every((k) => b.includes(k));
  const filtered = () => !sameKinds(kinds(), DEFAULT_KINDS) || agent() !== null || project() !== null;
  const resetFilters = () => {
    kinds.set([...DEFAULT_KINDS]);
    agent.set(null);
    project.set(null);
  };

  const projectItems = (): MenuEntry[] => [
    { id: ALL, label: "All projects", checked: project() === null },
    ...distinct(feed.items(), "project").map((p) => ({ id: p, label: p, checked: project() === p })),
  ];
  const agentItems = (): MenuEntry[] => [
    { id: ALL, label: "All agents", checked: agent() === null },
    ...distinct(feed.items(), "agent").map((a) => ({ id: a, label: a, checked: agent() === a })),
  ];

  return (
    <View testID="screen-activity" class="flex-1 flex-col bg-background">
      <View testID="activity-header" class={`flex-row flex-wrap items-center gap-2 border-b border-border px-4 ${mobile() ? "py-2" : "py-1.5"}`}>
        <Mono size={mobile() ? "lg" : "base"} bold>{itemLabel(props.item)}</Mono>
        <View class="flex-1" />
        <Menu
          testID="activity-project"
          trigger={<Button testID="activity-project-button" label={`${project() ?? "All projects"} ▾`} size="sm" variant="outline" />}
          items={projectItems()}
          onSelect={(id) => project.set(id === ALL ? null : id)}
        />
        <Menu
          testID="activity-agent"
          trigger={<Button testID="activity-agent-button" label={`${agent() ?? "All agents"} ▾`} size="sm" variant="outline" />}
          items={agentItems()}
          onSelect={(id) => agent.set(id === ALL ? null : id)}
        />
        <View class="flex-row gap-1">
          <Each of={FEED_KINDS}>
            {(k) => (
              <Button
                testID={`activity-kind-${k().id}`}
                label={`${kinds().includes(k().id) ? "✓ " : ""}${k().label}`}
                size="sm"
                variant={kinds().includes(k().id) ? "secondary" : "ghost"}
                onPress={() => toggleKind(k().id)}
              />
            )}
          </Each>
        </View>
      </View>
      <If
        when={visible().length > 0}
        else={
          <If
            when={filtered()}
            else={
              <EmptyState
                testID="activity-empty"
                glyph="✔"
                title="Nothing needs you."
                message={store.online() ? "Nothing has happened since you connected." : "Connect a machine to follow its activity."}
              />
            }
          >
            <EmptyState
              testID="activity-empty-filtered"
              glyph="⌕"
              title="No matching activity."
              message="No event matches these filters."
              actionLabel="Show all"
              onAction={resetFilters}
            />
          </If>
        }
      >
        <Scroll testID="activity-list" class="flex-1">
          <Each of={groups()}>
            {(g) => (
              <View class="flex-col">
                <View testID={`activity-day-${g().label.toLowerCase().replace(/\s+/g, "-")}`} class="h-7 flex-row items-center bg-muted px-4">
                  <Mono size="2xs" tone="muted" bold>{g().label}</Mono>
                </View>
                <Each of={g().items}>
                  {(i) => <FeedRow item={i()} mobile={mobile()} onPress={() => openItem(props, i())} />}
                </Each>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <View testID="activity-footer" class="h-8 flex-row items-center justify-center gap-2 border-t border-border px-4">
        <Mono size="xs" tone="muted">since connect</Mono>
        <If when={feed.history() === "loaded"}>
          <Mono size="xs" tone="muted">· task history from report</Mono>
        </If>
        <If when={feed.history() === "loading"}>
          <Badge testID="activity-history-loading" label="loading history…" tone="muted" variant="outline" />
        </If>
        <If when={feed.history() === "error" || feed.history() === "none"}>
          <Button testID="activity-load-history" label="Load task history" size="sm" variant="ghost" onPress={() => void feed.loadHistory()} />
        </If>
        <If when={feed.historyError()}>
          <Mono testID="activity-history-error" size="xs" tone="error">{`report: ${feed.historyError()}`}</Mono>
        </If>
      </View>
    </View>
  );
}

// Activity (docs/design/README.md §5.2): a reverse-chronological feed of what
// happened (agent status changes, task.*, review.*, lease.*, pane / process
// events, host notify and confirms, ci.*), grouped by day, filtered by kind,
// agent and project. Noisy pane events merge into one row (model.ts coalesce);
// the Panes chip is off by default. A click opens the agent's pane or the
// task (Board + task detail). History: since connect + `report` (⛔ G8),
// loaded on first open.
import { cleanup, effect, Scroll, signal, untracked, View } from "nsh";
import { ActionButton, Label, Menu, Pill, type MenuEntry, type Tone } from "../../ui";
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

/** v3: one small drawn dot per row; colour by meaning (red only for failures). */
export const DOT_TONE: Record<Tone, string> = {
  ok: "bg-tone-green",
  info: "bg-tone-blue",
  warn: "bg-tone-amber",
  error: "bg-tone-red",
  review: "bg-tone-amber",
  accent: "bg-tone-blue",
  agent: "bg-tone-teal",
  muted: "bg-faint",
  text: "bg-faint",
  subtext: "bg-faint",
};

function FeedRow(props: { item: FeedItem; mobile: boolean; onPress: () => void }) {
  const i = () => props.item;
  return (
    <View
      testID={`activity-row-${i().id}`}
      role="button"
      accessibilityLabel={i().text}
      onPress={props.onPress}
      class={`flex-row items-center gap-3 rounded-[6px] px-3 hover:bg-raised ${props.mobile ? "h-11" : "h-7"}`}
    >
      <Label size="sm" tone="faint" class="w-10">{clock(i().at)}</Label>
      <View testID={`activity-row-${i().id}-dot`} accessibilityLabel={i().kind} class={`h-[6px] w-[6px] rounded-full ${DOT_TONE[i().tone] ?? "bg-faint"}`} />
      <Label truncate class="flex-1">{i().text}</Label>
      <If when={i().project && !props.mobile}>
        <Label size="sm" tone="faint">{i().project!}</Label>
      </If>
    </View>
  );
}

/** v3 empty state: Inter, centred, one optional action. */
function Empty(props: { testID: string; title: string; message: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View testID={props.testID} class="flex-1 items-center justify-center gap-2 p-6">
      <Label size="lg" tone="strong" class="text-center">{props.title}</Label>
      <Label tone="muted" class="text-center">{props.message}</Label>
      <If when={props.actionLabel}>
        <ActionButton testID={`${props.testID}-action`} label={props.actionLabel!} kind="primary" onPress={props.onAction} />
      </If>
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
      <View testID="activity-header" class={`flex-row flex-wrap items-center gap-2 px-4 ${mobile() ? "py-2" : "py-2"}`}>
        <Label size={mobile() ? "xl" : "lg"} tone="strong">{itemLabel(props.item)}</Label>
        <View class="flex-1" />
        <Menu
          testID="activity-project"
          trigger={<ActionButton testID="activity-project-button" label={project() ?? "All projects"} size="sm" kind="neutral" />}
          items={projectItems()}
          onSelect={(id) => project.set(id === ALL ? null : id)}
        />
        <Menu
          testID="activity-agent"
          trigger={<ActionButton testID="activity-agent-button" label={agent() ?? "All agents"} size="sm" kind="neutral" />}
          items={agentItems()}
          onSelect={(id) => agent.set(id === ALL ? null : id)}
        />
        <View class="flex-row gap-1">
          <Each of={FEED_KINDS}>
            {(k) => (
              <ActionButton
                testID={`activity-kind-${k().id}`}
                label={k().label}
                size="sm"
                kind={kinds().includes(k().id) ? "neutral" : "ghost"}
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
              <Empty
                testID="activity-empty"
                title="Nothing needs you."
                message={store.online() ? "Nothing has happened since you connected." : "Connect a machine to follow its activity."}
              />
            }
          >
            <Empty
              testID="activity-empty-filtered"
              title="No matching activity."
              message="No event matches these filters."
              actionLabel="Show all"
              onAction={resetFilters}
            />
          </If>
        }
      >
        <Scroll testID="activity-list" class="flex-1 px-2">
          <Each of={groups()}>
            {(g) => (
              <View class="flex-col pb-2">
                <View testID={`activity-day-${g().label.toLowerCase().replace(/\s+/g, "-")}`} class="h-7 flex-row items-center px-3">
                  <Label size="xs" tone="faint">{g().label}</Label>
                </View>
                <Each of={g().items}>
                  {(i) => <FeedRow item={i()} mobile={mobile()} onPress={() => openItem(props, i())} />}
                </Each>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <View testID="activity-footer" class="h-8 flex-row items-center justify-center gap-2 border-t border-hairline px-4">
        <Label size="sm" tone="faint">since connect</Label>
        <If when={feed.history() === "loaded"}>
          <Label size="sm" tone="faint">· task history from report</Label>
        </If>
        <If when={feed.history() === "loading"}>
          <Pill testID="activity-history-loading" label="loading history…" />
        </If>
        <If when={feed.history() === "error" || feed.history() === "none"}>
          <ActionButton testID="activity-load-history" label="Load task history" size="sm" kind="ghost" onPress={() => void feed.loadHistory()} />
        </If>
        <If when={feed.historyError()}>
          <Label testID="activity-history-error" size="sm" tone="red">{`report: ${feed.historyError()}`}</Label>
        </If>
      </View>
    </View>
  );
}

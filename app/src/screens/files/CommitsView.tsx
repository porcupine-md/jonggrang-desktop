// The desktop "Commits" segment: the commit list (git_log, or the task commits of
// `report` on an older host, ⛔ G6) in the Changes column, and on the right the
// branch picker plus the selected commit with its task's diff when one matches.
import { computed, effect, signal, untracked, Text, View, Scroll } from "nsh";
import { ActionButton, Badge, Label, Mono, errorText } from "../../ui";
import type { GitCommit, Store } from "../../store";
import { BranchPicker, testKey } from "./GitViews";
import { diffChanges, parseDiff, shortSha, type ChangeFile, type TaskCommit } from "./model";
import { FileDiff, type DiffLayout } from "./parts";

const LOG_PAGE = 30;

const ago = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

export interface HistoryState {
  commits: () => GitCommit[];
  next: () => number | null;
  error: () => string | null;
  loading: () => boolean;
  selected: () => string | null;
  select: (sha: string | null) => void;
  load: (offset?: number) => Promise<void>;
}

/** git_log pages and the selection, shared by the list and the detail. */
export function createHistory(store: Store, useLog: () => boolean): HistoryState {
  const commits = signal<GitCommit[]>([]);
  const next = signal<number | null>(null);
  const error = signal<string | null>(null);
  const loading = signal(false);
  const selected = signal<string | null>(null);
  const load = async (offset = 0) => {
    if (!useLog()) return;
    loading.set(true);
    try {
      const l = await store.gitLog(LOG_PAGE, offset);
      commits.set(offset === 0 ? l.commits : [...commits(), ...l.commits]);
      next.set(l.next_offset ?? null);
      error.set(null);
    } catch (e) {
      error.set(errorText(e));
    }
    loading.set(false);
  };
  return {
    commits,
    next,
    error,
    loading,
    selected,
    select: (sha) => selected.set(sha),
    load,
  };
}

export function CommitList(props: { history: HistoryState; useLog: () => boolean; taskCommits: () => TaskCommit[] }) {
  const h = props.history;
  return (
    <Scroll testID="history-list" class="flex-1" contentClass="pb-3">
      <If when={props.useLog()}>
        <Each of={h.commits()}>
          {(c) => (
            <View
              testID={`commit-${c().short}`}
              role="button"
              accessibilityLabel={c().subject}
              onPress={() => h.select(c().commit)}
              class={`mx-2 flex-row items-start gap-3 px-2 py-1.5 rounded-[6px] hover:bg-raised ${h.selected() === c().commit ? "bg-raised" : ""}`}
            >
              <Text class="font-mono text-[12px] leading-[18px] text-tone-blue">{c().short}</Text>
              <View class="flex-1 flex-col">
                <Label tone="strong" truncate>{c().subject}</Label>
                <Label size="sm" tone="faint" truncate>{[c().author, ago(c().date)].filter(Boolean).join(" · ")}</Label>
              </View>
            </View>
          )}
        </Each>
        <If when={h.next() !== null}>
          <View class="px-4 pt-2">
            <ActionButton testID="history-more" label="Load more" size="md" busy={h.loading()} onPress={() => void h.load(h.next()!)} />
          </View>
        </If>
        <If when={!h.loading() && h.commits().length === 0 && !h.error()}>
          <Label class="px-4 py-2" size="sm" tone="muted">No commits yet.</Label>
        </If>
        <If when={h.error()}>
          <Label testID="history-error" class="px-4 py-2" size="sm" tone="red">{h.error() ?? ""}</Label>
        </If>
      </If>
      <If when={!props.useLog()}>
        <View testID="history" class="flex-col">
          <View testID="history-gap" class="flex-row items-center gap-2 px-4 py-2">
            <Badge label="⛔ G6" tone="muted" variant="outline" />
            <Label size="sm" tone="muted" class="flex-1">No git log on this host: task commits from the team report.</Label>
          </View>
          <Each of={props.taskCommits().filter((t) => t.commit)}>
            {(t) => (
              <View
                testID={`history-${testKey(t().id)}`}
                role="button"
                accessibilityLabel={t().title}
                onPress={() => h.select(t().commit)}
                class={`mx-2 flex-row items-start gap-3 px-2 py-1.5 rounded-[6px] hover:bg-raised ${h.selected() === t().commit ? "bg-raised" : ""}`}
              >
                <Text class="font-mono text-[12px] leading-[18px] text-tone-blue">{shortSha(t().commit)}</Text>
                <View class="flex-1 flex-col">
                  <Label tone="strong" truncate>{t().title}</Label>
                  <Label size="sm" tone="faint" truncate>{[t().agent, t().id].filter(Boolean).join(" · ")}</Label>
                </View>
              </View>
            )}
          </Each>
          <If when={!props.taskCommits().some((t) => t.commit)}>
            <Label class="px-4 py-2" size="sm" tone="muted">No task commits yet.</Label>
          </If>
        </View>
      </If>
    </Scroll>
  );
}

export function CommitDetail(props: {
  store: Store;
  history: HistoryState;
  useLog: () => boolean;
  taskCommits: () => TaskCommit[];
  layout: () => DiffLayout;
  onSwitched: () => void;
}) {
  const h = props.history;
  const commit = computed(() => h.commits().find((c) => c.commit === h.selected()) ?? null);
  /** The report task whose commit this is (same sha prefix). */
  const task = computed(() => {
    const sha = h.selected();
    if (!sha) return null;
    return props.taskCommits().find((t) => t.commit && (t.commit.startsWith(sha.slice(0, 7)) || sha.startsWith(t.commit.slice(0, 7)))) ?? null;
  });
  const files = signal<ChangeFile[]>([]);
  const diffError = signal<string | null>(null);
  let gen = 0;
  const loadTask = async (id: string | null) => {
    const g = ++gen;
    files.set([]);
    diffError.set(null);
    if (!id) return;
    try {
      const patch = await props.store.diff(id, 1048576);
      if (g === gen) files.set(diffChanges(parseDiff(patch)));
    } catch (e) {
      if (g === gen) diffError.set(errorText(e));
    }
  };
  effect(() => {
    const id = task()?.id ?? null;
    untracked(() => void loadTask(id));
  });
  return (
    <View testID="commit-detail" class="flex-1 flex-col">
      <If when={props.useLog()}>
        <BranchPicker store={props.store} onSwitched={() => {
          void h.load();
          props.onSwitched();
        }} />
      </If>
      <If when={h.selected()} else={<Label class="p-4" size="sm" tone="muted">Pick a commit.</Label>}>
        <View class="flex-col gap-1 px-4 py-3 border-b border-hairline">
          <Label testID="commit-detail-subject" size="lg" tone="strong">{commit()?.subject ?? task()?.title ?? ""}</Label>
          <Mono size="xs" tone="muted">{h.selected() ?? ""}</Mono>
          <Label size="sm" tone="muted">{[commit()?.author ?? task()?.agent, commit()?.date, task() ? `task ${task()!.id}` : ""].filter(Boolean).join(" · ")}</Label>
        </View>
        <Scroll class="flex-1">
          <If when={diffError()}>
            <Label class="p-4" size="sm" tone="red">{diffError() ?? ""}</Label>
          </If>
          <Each of={files()}>
            {(f) => (
              <View class="flex-col">
                <View class="flex-row items-center gap-2 px-4 h-8 bg-surface">
                  <Mono size="sm" bold truncate class="flex-1">{f().path}</Mono>
                </View>
                <FileDiff file={f()} layout={props.layout()} />
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}

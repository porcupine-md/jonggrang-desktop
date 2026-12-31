// 0.48 parts of the Files screen (screens.md §4 with files_list, grep and the
// git tools): the directory tree, search in files and the branch picker.
// FilesView falls back to its partial views when the host lacks a tool
// (store.supports / `unsupported:` errors).
import { computed, signal, Text, View, Scroll } from "nsh";
import { Input, Tree, type TreeItem } from "nsh/base";
import { Badge, Button, IconButton, Mono, TEXT_SIZE, TONE_TEXT, errorText } from "../../ui";
import { isUnsupported, type FileEntry, type GitBranch, type GrepMatch, type Store } from "../../store";
import { errorInfo, FILE_STATUS, isDirty, porcelainStatus, statusByPath, statusEntries, type ErrorInfo, type FileStatus } from "./model";

export const testKey = (path: string) => path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
const message = errorText;

export function StatusLetter(props: { status: FileStatus | null | undefined }) {
  const spec = () => (props.status ? FILE_STATUS[props.status] : null);
  return (
    <Text class={`w-3 font-mono font-bold ${TEXT_SIZE.xs} ${spec() ? TONE_TEXT[spec()!.tone] : "text-muted-foreground"}`}>
      {spec()?.letter ?? " "}
    </Text>
  );
}

/** An action error shown by its code (badge) with the host's text under it. */
export function ErrorLine(props: { error: ErrorInfo; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-col gap-0.5 px-3 py-1.5">
      <View class="flex-row items-center gap-2">
        <Badge testID={props.testID ? `${props.testID}-code` : undefined} label={props.error.code} tone="error" variant="outline" />
        <Mono size="xs" tone="error" class="flex-1">{props.error.label}</Mono>
      </View>
      <Mono size="xs" tone="muted">{props.error.message}</Mono>
    </View>
  );
}

// ---------------------------------------------------------------- directory tree (files_list)

export interface FileBrowserProps {
  store: Store;
  mobile: () => boolean;
  selected: () => string | null;
  onOpen: (path: string) => void;
  /** The host lacks files_list: the caller shows its fallback tree. */
  onUnsupported: () => void;
}

const PAGE = 500;

export function FileBrowser(props: FileBrowserProps) {
  const store = props.store;
  /** Children per dir ("" is the root), in host order (dirs first after sorting). */
  const dirs = signal<Record<string, FileEntry[]>>({});
  const more = signal<Record<string, number | null>>({});
  const expanded = signal<string[]>([]);
  const error = signal<string | null>(null);
  const loading = new Set<string>();

  const load = async (dir: string, offset = 0) => {
    const key = `${dir}@${offset}`;
    if (loading.has(key)) return;
    loading.add(key);
    try {
      const list = await store.filesList({ path: dir || undefined, depth: 1, offset, limit: PAGE });
      const prev = offset > 0 ? (dirs()[dir] ?? []) : [];
      const sorted = [...prev, ...list.entries].sort((a, b) => (a.type === "dir") !== (b.type === "dir") ? (a.type === "dir" ? -1 : 1) : a.name.localeCompare(b.name));
      dirs.set({ ...dirs(), [dir]: sorted });
      more.set({ ...more(), [dir]: list.next_offset ?? null });
      error.set(null);
    } catch (e) {
      if (isUnsupported(e)) props.onUnsupported();
      else error.set(message(e));
    } finally {
      loading.delete(key);
    }
  };
  void load("");

  const idOf = (e: FileEntry) => (e.type === "dir" ? `${e.path}/` : e.path);
  const toItems = (dir: string): TreeItem[] => {
    const out: TreeItem[] = (dirs()[dir] ?? []).map((e) =>
      e.type === "dir" ? { id: idOf(e), label: e.name, expandable: true, children: toItems(e.path) } : { id: idOf(e), label: e.name },
    );
    if (more()[dir] != null) out.push({ id: `more:${dir}`, label: "… more" });
    return out;
  };
  const items = computed(() => toItems(""));
  const statusOf = computed(() => {
    const m = new Map<string, FileStatus | null>();
    for (const list of Object.values(dirs())) for (const e of list) m.set(idOf(e), porcelainStatus(e.git));
    return m;
  });
  const changedDir = computed(() => new Set(Object.values(dirs()).flat().filter((e) => e.type === "dir" && e.git_changed).map(idOf)));

  return (
    <View testID="files-browser" class="flex-1 flex-col">
      <If when={error()}>
        <View testID="files-browser-error" class="p-3">
          <Mono size="xs" tone="error">{error() ?? ""}</Mono>
        </View>
      </If>
      <Tree
        testID="files-tree"
        accessibilityLabel="Project files"
        class="flex-1"
        items={items()}
        expanded={expanded()}
        onExpandedChange={(e) => {
          const added = e.expanded.filter((id) => !expanded().includes(id));
          expanded.set(e.expanded);
          for (const id of added) {
            const dir = id.replace(/\/$/, "");
            if (!dirs()[dir]) void load(dir);
          }
        }}
        selected={props.selected()}
        onItemPress={(e) => {
          if (e.id.startsWith("more:")) {
            const dir = e.id.slice(5);
            const off = more()[dir];
            if (off != null) void load(dir, off);
          } else if (!e.id.endsWith("/")) props.onOpen(e.id);
          // A folder's press expands it through onExpandedChange (which loads it).
        }}
        itemClass="h-6 px-2 hover:bg-accent selected:bg-accent"
        renderItem={(entry) => (
          <View testID={`tree-${testKey(entry.id)}`} class="flex-row items-center gap-1.5" style={{ paddingLeft: entry.depth * 12 }}>
            <If when={entry.folder} else={<StatusLetter status={statusOf().get(entry.id)} />}>
              <Text class={`font-mono ${TEXT_SIZE.xs} text-status-info`}>{expanded().includes(entry.id) ? "▾" : "▸"}</Text>
            </If>
            <Text class={`font-mono ${TEXT_SIZE.sm} line-clamp-1 ${entry.folder ? "text-status-info" : entry.id.startsWith("more:") ? "text-muted-foreground" : "text-foreground"}`}>
              {entry.label}
            </Text>
            <If when={changedDir().has(entry.id)}>
              <Text class={`font-mono ${TEXT_SIZE["2xs"]} text-status-warn`}>●</Text>
            </If>
          </View>
        )}
        empty={
          <View class="p-3">
            <Mono size="xs" tone="muted">{dirs()[""] ? "Empty project." : "Loading…"}</Mono>
          </View>
        }
      />
    </View>
  );
}

// ---------------------------------------------------------------- search in files (grep)

export function GrepPanel(props: { store: Store; onOpen: (path: string, line: number) => void; onClose: () => void }) {
  const query = signal("");
  const ignoreCase = signal(true);
  const hits = signal<GrepMatch[] | null>(null);
  const truncated = signal(false);
  const error = signal<string | null>(null);
  const busy = signal(false);
  let gen = 0;
  const run = async () => {
    const q = query().trim();
    if (!q) return;
    const g = ++gen;
    busy.set(true);
    try {
      const r = await props.store.grep(q, { fixed: true, ignoreCase: ignoreCase(), max: 200 });
      if (g !== gen) return;
      hits.set(r.matches);
      truncated.set(r.truncated);
      error.set(null);
    } catch (e) {
      if (g === gen) error.set(message(e));
    }
    if (g === gen) busy.set(false);
  };
  return (
    <View testID="grep-panel" class="flex-col border-b border-border">
      <View class="flex-row items-center gap-1 px-2 py-1.5">
        <Input
          testID="grep-query"
          class={`flex-1 h-7 px-2 rounded-sm bg-muted font-mono ${TEXT_SIZE.sm} text-foreground`}
          placeholder="Search in files…"
          value={query()}
          onChange={(e) => query.set(e.value)}
          onSubmit={() => void run()}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <IconButton testID="grep-case" icon="Aa" label="Match case" size="sm" selected={!ignoreCase()} onPress={() => ignoreCase.set(!ignoreCase())} />
        <Button testID="grep-go" label="Search" size="sm" variant="outline" busy={busy()} onPress={() => void run()} />
        <IconButton testID="grep-close" icon="✕" label="Close search" size="sm" onPress={props.onClose} />
      </View>
      <If when={error()}>
        <View class="px-3 pb-2">
          <Mono size="xs" tone="error">{error() ?? ""}</Mono>
        </View>
      </If>
      <If when={hits() !== null}>
        <Mono testID="grep-count" size="xs" tone="muted" class="px-3">
          {`${hits()?.length ?? 0} match${hits()?.length === 1 ? "" : "es"}${truncated() ? " (first 200)" : ""}`}
        </Mono>
        <Scroll testID="grep-results" style={{ height: Math.min(240, Math.max(1, hits()?.length ?? 0) * 24) }}>
          <Each of={hits() ?? []}>
            {(m, i) => (
              <View
                testID={`grep-hit-${i()}`}
                role="button"
                accessibilityLabel={`${m().path}:${m().line}`}
                onPress={() => props.onOpen(m().path, m().line)}
                class="flex-row items-center gap-2 px-3 h-6 hover:bg-accent"
              >
                <Mono size="xs" tone="info" truncate class="max-w-[45%]">{`${m().path}:${m().line}`}</Mono>
                <Mono size="xs" truncate class="flex-1">{m().text.trim()}</Mono>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}

/** Changed paths → status letters for the tree and viewer (from `store.gitStatus`). */
export const gitStatusOf = (store: Store) => statusByPath(store.gitStatus() ? statusEntries(store.gitStatus()!) : []);

// ---------------------------------------------------------------- History (git_log) + branches

export function BranchPicker(props: { store: Store; onSwitched: () => void }) {
  const store = props.store;
  const branches = signal<GitBranch[]>([]);
  const current = signal<string | null>(null);
  const open = signal(false);
  const error = signal<ErrorInfo | null>(null);
  const switching = signal<string | null>(null);
  const load = async () => {
    try {
      const b = await store.gitBranches(false);
      branches.set(b.branches);
      current.set(b.current ?? b.branches.find((x) => x.current)?.name ?? null);
    } catch (e) {
      error.set(errorInfo(e));
    }
  };
  void load();
  const switchTo = async (name: string) => {
    error.set(null);
    switching.set(name);
    try {
      await store.gitBranchSwitch(name);
      open.set(false);
      await load();
      props.onSwitched();
    } catch (e) {
      error.set(errorInfo(e));
    }
    switching.set(null);
  };
  return (
    <View testID="branch-picker" class="flex-col border-b border-border">
      <View class="flex-row items-center gap-2 px-3 h-9">
        <Button testID="branch-current" label={`⎇ ${current() ?? "…"} ▾`} size="sm" variant="outline" onPress={() => open.set(!open())} />
        <If when={isDirty(store.gitStatus())}>
          <Mono testID="branch-dirty" size="xs" tone="warn">● uncommitted changes</Mono>
        </If>
        <View class="flex-1" />
      </View>
      <If when={open()}>
        <View testID="branch-list" class="flex-col pb-1">
          <Each of={branches()}>
            {(b) => (
              <View testID={`branch-${testKey(b().name)}`} class={`flex-row items-center gap-2 px-3 h-7 ${b().current ? "bg-accent" : ""}`}>
                <Mono size="xs" tone={b().current ? "ok" : "muted"} class="w-3">{b().current ? "●" : " "}</Mono>
                <Mono size="sm" tone="review" truncate class="w-[160px]">{b().name}</Mono>
                <Mono size="xs" tone="muted" truncate class="flex-1">{[b().ahead ? `↑${b().ahead}` : "", b().behind ? `↓${b().behind}` : "", b().upstream_gone ? "gone" : "", b().subject ?? ""].filter(Boolean).join(" ")}</Mono>
                <If when={store.canAct() && !b().current}>
                  <Button
                    testID={`branch-switch-${testKey(b().name)}`}
                    label={switching() === b().name ? (store.mode() !== "full" ? "Waiting for approval on host…" : "Switching…") : "Switch"}
                    size="sm"
                    variant="ghost"
                    busy={switching() === b().name}
                    disabled={switching() !== null}
                    onPress={() => void switchTo(b().name)}
                  />
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>
      <If when={error()}>
        <ErrorLine testID="branch-error" error={error()!} />
      </If>
    </View>
  );
}

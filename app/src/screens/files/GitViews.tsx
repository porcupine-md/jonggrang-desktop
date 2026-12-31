// 0.48 parts of the Files screen (screens.md §4 with files_list, grep and the
// git tools): the directory tree, search in files, the git Changes view with
// stage / unstage and a commit box, the structured paged diff, the history
// (git_log) and the branch picker. FilesView falls back to its partial views
// when the host lacks a tool (store.supports / `unsupported:` errors).
import { computed, signal, Text, View, Scroll } from "nsh";
import { Input, Tree, type TreeItem } from "nsh/base";
import { Badge, Button, EmptyState, IconButton, Mono, TEXT_SIZE, TONE_TEXT } from "../../ui";
import { isUnsupported, type FileEntry, type GitBranch, type GitCommit, type GitDiffFile, type GrepMatch, type Store } from "../../store";
import {
  changeStatus,
  errorInfo,
  FILE_STATUS,
  hunkRows,
  isDirty,
  porcelainStatus,
  statusByPath,
  statusEntries,
  type ChangeArea,
  type ChangeEntry,
  type ErrorInfo,
  type FileStatus,
} from "./model";

export const testKey = (path: string) => path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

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

// ---------------------------------------------------------------- structured diff (git_diff)

function DiffFileBlock(props: { file: GitDiffFile; testID: string }) {
  const status = () => changeStatus(props.file.status);
  return (
    <View testID={props.testID} class="flex-col border-b border-border">
      <View class="flex-row items-center gap-2 px-3 h-8 bg-muted">
        <StatusLetter status={status()} />
        <Mono size="sm" bold truncate class="flex-1">{props.file.from ? `${props.file.from} → ${props.file.path}` : props.file.path}</Mono>
        <Mono size="xs" tone="ok">{`+${props.file.additions}`}</Mono>
        <Mono size="xs" tone="error">{`−${props.file.deletions}`}</Mono>
      </View>
      <If when={props.file.binary}>
        <Mono size="xs" tone="muted" class="px-3 py-1">Binary file</Mono>
      </If>
      <Each of={props.file.hunks}>
        {(h) => (
          <View class="flex-col">
            <Text class={`font-mono ${TEXT_SIZE.xs} text-status-info px-3 py-0.5`}>{h().header}</Text>
            <Each of={hunkRows(h())}>
              {(r) => (
                <View class={`flex-row ${r().kind === "add" ? "bg-diff-add" : r().kind === "remove" ? "bg-diff-remove" : ""}`}>
                  <Text class={`w-10 text-right pr-1 font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{r().oldNo === null ? "" : String(r().oldNo)}</Text>
                  <Text class={`w-10 text-right pr-1 font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{r().newNo === null ? "" : String(r().newNo)}</Text>
                  <Text class={`w-4 font-mono ${TEXT_SIZE.xs} ${r().kind === "add" ? "text-status-ok" : r().kind === "remove" ? "text-status-error" : "text-muted-foreground"}`}>
                    {r().kind === "add" ? "+" : r().kind === "remove" ? "-" : " "}
                  </Text>
                  <Text class={`flex-1 font-mono ${TEXT_SIZE.xs} ${r().kind === "meta" ? "text-muted-foreground" : "text-foreground"}`}>{r().text}</Text>
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
      <If when={props.file.truncated}>
        <Mono size="xs" tone="warn" class="px-3 py-1">Diff truncated by the host.</Mono>
      </If>
    </View>
  );
}

export interface PagedDiffProps {
  files: () => GitDiffFile[];
  total: () => number;
  hasMore: () => boolean;
  loadingMore: () => boolean;
  onMore: () => void;
  testID: string;
}

/** A page of `git_diff` files with "Load more" (next_offset). */
export function PagedDiff(props: PagedDiffProps) {
  return (
    <Scroll testID={props.testID} class="flex-1">
      <Each of={props.files()}>{(f) => <DiffFileBlock file={f()} testID={`diff-file-${testKey(f().path)}`} />}</Each>
      <If when={props.files().length === 0}>
        <Mono size="xs" tone="muted" class="p-3">No changes.</Mono>
      </If>
      <If when={props.hasMore()}>
        <View class="flex-row items-center gap-2 p-3">
          <Button testID={`${props.testID}-more`} label={`Load more (${props.files().length} of ${props.total()})`} size="sm" variant="outline" busy={props.loadingMore()} onPress={props.onMore} />
        </View>
      </If>
    </Scroll>
  );
}

// ---------------------------------------------------------------- Changes (git_status + git_diff)

export interface GitChangesProps {
  store: Store;
  mobile: () => boolean;
  onOpenFile: (path: string) => void;
  /** Changed-file count for the header and segment badge. */
  onCount?: (n: number) => void;
}

const AREA_LABEL: Record<ChangeArea, string> = { conflicted: "Conflicts", staged: "Staged", unstaged: "Changes", untracked: "Untracked" };

export function GitChanges(props: GitChangesProps) {
  const store = props.store;
  const mobile = props.mobile;
  const loaded = signal(false);
  const statusError = signal<string | null>(null);
  const entries = computed(() => (store.gitStatus() ? statusEntries(store.gitStatus()!) : []));
  const selected = signal<string | null>(null); // entry key
  const selectedEntry = computed(() => entries().find((e) => e.key === selected()) ?? null);

  // The diff on the right: one file (its area) or all against HEAD, paged.
  const diffFiles = signal<GitDiffFile[]>([]);
  const diffTotal = signal(0);
  const diffNext = signal<number | null>(null);
  const diffError = signal<string | null>(null);
  const loadingMore = signal(false);
  let diffGen = 0;

  const loadDiff = async (offset = 0) => {
    const e = selectedEntry();
    const g = offset === 0 ? ++diffGen : diffGen;
    if (offset === 0) {
      diffFiles.set([]);
      diffError.set(null);
    }
    if (e && (e.area === "untracked" || e.area === "conflicted")) return;
    loadingMore.set(offset > 0);
    try {
      const d = await store.gitDiff({ against: e ? (e.area === "staged" ? "staged" : "unstaged") : "head", path: e?.path, offset });
      if (g !== diffGen) return;
      diffFiles.set(offset === 0 ? d.files : [...diffFiles(), ...d.files]);
      diffTotal.set(d.total_files);
      diffNext.set(d.next_offset ?? null);
    } catch (err) {
      if (g === diffGen) diffError.set(message(err));
    }
    loadingMore.set(false);
  };

  const refresh = async () => {
    try {
      await store.refreshGit();
      statusError.set(null);
    } catch (e) {
      statusError.set(message(e));
    }
    loaded.set(true);
    props.onCount?.(new Set(entries().map((e) => e.path)).size);
    if (selected() && !selectedEntry()) selected.set(null);
    void loadDiff();
  };
  void refresh();

  const select = (key: string | null) => {
    selected.set(key);
    void loadDiff();
  };

  // --- actions (hidden in read-only mode) ---
  const actionError = signal<ErrorInfo | null>(null);
  const busyPaths = signal<string[]>([]);
  const toggleStage = async (e: ChangeEntry) => {
    busyPaths.set([...busyPaths(), e.key]);
    actionError.set(null);
    try {
      if (e.area === "staged") await store.gitUnstage([e.path]);
      else await store.gitStage([e.path]);
    } catch (err) {
      actionError.set(errorInfo(err));
    }
    busyPaths.set(busyPaths().filter((k) => k !== e.key));
    await refresh();
  };
  const commitMsg = signal("");
  const committing = signal(false);
  const committed = signal<string | null>(null);
  const stagedCount = computed(() => entries().filter((e) => e.area === "staged").length);
  const needsConfirm = () => store.mode() !== "full";
  const commit = async () => {
    const msg = commitMsg().trim();
    if (!msg || stagedCount() === 0 || committing()) return;
    committing.set(true);
    actionError.set(null);
    committed.set(null);
    try {
      const r = (await store.gitCommit(msg)) as { short?: string; commit?: string } | null;
      commitMsg.set("");
      committed.set(r?.short ?? r?.commit?.slice(0, 7) ?? "done");
    } catch (err) {
      actionError.set(errorInfo(err));
    }
    committing.set(false);
    await refresh();
  };

  const branchLine = () => {
    const s = store.gitStatus();
    if (!s) return "";
    const b = s.detached ? `detached ${s.commit?.slice(0, 7) ?? ""}` : (s.branch ?? "");
    return [b, s.ahead ? `↑${s.ahead}` : "", s.behind ? `↓${s.behind}` : ""].filter(Boolean).join(" ");
  };

  const row = (e: () => ChangeEntry) => (
    <View
      testID={`change-${e().area}-${testKey(e().path)}`}
      role="button"
      accessibilityLabel={`${e().path} (${AREA_LABEL[e().area]})`}
      onPress={() => select(e().key)}
      class={`flex-row items-center gap-2 px-3 h-7 hover:bg-accent ${selected() === e().key ? "bg-accent" : ""}`}
    >
      <StatusLetter status={e().status} />
      <Mono size="sm" truncate class="flex-1">{e().path}</Mono>
      <If when={store.canAct() && e().area !== "conflicted"}>
        <IconButton
          testID={`${e().area === "staged" ? "unstage" : "stage"}-${testKey(e().path)}`}
          icon={e().area === "staged" ? "−" : "+"}
          label={e().area === "staged" ? `Unstage ${e().path}` : `Stage ${e().path}`}
          size="sm"
          disabled={busyPaths().includes(e().key)}
          onPress={() => void toggleStage(e())}
        />
      </If>
    </View>
  );

  const AREAS: ChangeArea[] = ["conflicted", "staged", "unstaged", "untracked"];
  const list = (
    <View testID="changes-list" class={`flex-col ${mobile() ? "flex-1" : "w-[300px] border-r border-border"}`}>
      <View class="flex-row items-center gap-2 px-3 h-8 border-b border-border">
        <Mono testID="changes-branch" size="xs" tone="review" class="flex-1">{`⎇ ${branchLine()}`}</Mono>
        <Button testID="changes-all" label="All" size="sm" variant={selected() === null ? "secondary" : "ghost"} onPress={() => select(null)} />
      </View>
      <Scroll class="flex-1">
        <Each of={AREAS}>
          {(area) => (
            <If when={entries().some((e) => e.area === area())}>
              <View testID={`changes-area-${area()}`} class="flex-col">
                <Mono size="xs" tone="muted" bold class="px-3 pt-2 pb-1">
                  {`${AREA_LABEL[area()]} ${entries().filter((e) => e.area === area()).length}`}
                </Mono>
                <Each of={entries().filter((e) => e.area === area())}>{(e) => row(e)}</Each>
              </View>
            </If>
          )}
        </Each>
      </Scroll>
      <If when={store.canAct()}>
        <View testID="commit-box" class="flex-col gap-1.5 p-2 border-t border-border">
          <Input
            testID="commit-message"
            class={`h-8 px-2 rounded-sm bg-muted font-mono ${TEXT_SIZE.sm} text-foreground`}
            placeholder={stagedCount() ? `Commit message (${stagedCount()} staged)` : "Stage files to commit"}
            value={commitMsg()}
            onChange={(e) => commitMsg.set(e.value)}
            onSubmit={() => void commit()}
          />
          <View class="flex-row items-center gap-2">
            <Button
              testID="commit-go"
              label="Commit"
              size="sm"
              variant="primary"
              busy={committing()}
              disabled={!commitMsg().trim() || stagedCount() === 0 || committing()}
              onPress={() => void commit()}
            />
            <If when={committing()}>
              <Mono testID="commit-pending" size="xs" tone="warn" class="flex-1">{needsConfirm() ? "◇ waiting for approval on host…" : "committing…"}</Mono>
            </If>
            <If when={!committing() && committed()}>
              <Mono testID="commit-done" size="xs" tone="ok" class="flex-1">{`✔ committed ${committed() ?? ""}`}</Mono>
            </If>
          </View>
        </View>
      </If>
      <If when={actionError()}>
        <ErrorLine testID="changes-action-error" error={actionError()!} />
      </If>
    </View>
  );

  const detail = (
    <View testID="changes-detail" class="flex-1 flex-col">
      <View class="flex-row items-center gap-2 px-3 h-9 border-b border-border">
        <If when={mobile()}>
          <IconButton testID="changes-back" icon="‹" label="Back" size="sm" onPress={() => selected.set(null)} />
        </If>
        <Mono testID="changes-detail-title" size="sm" truncate class="flex-1">
          {selectedEntry() ? `${selectedEntry()!.path} · ${AREA_LABEL[selectedEntry()!.area].toLowerCase()}` : `All changes vs HEAD (${diffTotal()} files)`}
        </Mono>
        <If when={selectedEntry()}>
          <Button testID="changes-open-file" label="Open File" size="sm" variant="ghost" onPress={() => props.onOpenFile(selectedEntry()!.path)} />
        </If>
      </View>
      <If when={diffError()}>
        <View testID="changes-diff-error" class="p-3">
          <Mono size="sm" tone="error">{diffError() ?? ""}</Mono>
        </View>
      </If>
      <If when={selectedEntry()?.area === "untracked"}>
        <EmptyState testID="changes-untracked" glyph="?" title="Untracked file" message="Not in git yet: stage it to include it, or open the file." />
      </If>
      <If when={selectedEntry()?.area === "conflicted"}>
        <EmptyState testID="changes-conflict" glyph="U" title="Merge conflict" message="Resolve it on the host, then stage the file." />
      </If>
      <If when={!diffError() && selectedEntry()?.area !== "untracked" && selectedEntry()?.area !== "conflicted"}>
        <PagedDiff
          testID="changes-diff"
          files={diffFiles}
          total={diffTotal}
          hasMore={() => diffNext() !== null}
          loadingMore={loadingMore}
          onMore={() => {
            const n = diffNext();
            if (n !== null) void loadDiff(n);
          }}
        />
      </If>
    </View>
  );

  return (
    <View testID="git-changes" class="flex-1 flex-col">
      <If when={statusError()}>
        <View testID="changes-error" class="p-3">
          <Mono size="sm" tone="error">{statusError() ?? ""}</Mono>
        </View>
      </If>
      <If when={loaded() && !statusError() && entries().length === 0}>
        <EmptyState testID="changes-empty" glyph="✓" title="Working tree clean" message={`On ${branchLine() || "HEAD"}. History lists the commits.`} />
      </If>
      <If when={entries().length > 0}>
        <View class="flex-1 flex-row">
          <If when={!mobile() || !selectedEntry()}>{list}</If>
          <If when={!mobile() || selectedEntry()}>{detail}</If>
        </View>
      </If>
    </View>
  );
}

/** Changed paths → status letters for the tree and viewer (from `store.gitStatus`). */
export const gitStatusOf = (store: Store) => statusByPath(store.gitStatus() ? statusEntries(store.gitStatus()!) : []);

// ---------------------------------------------------------------- History (git_log) + branches

const LOG_PAGE = 30;

const ago = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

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

export function GitHistory(props: { store: Store; mobile: () => boolean; onSwitched: () => void }) {
  const store = props.store;
  const commits = signal<GitCommit[]>([]);
  const next = signal<number | null>(null);
  const error = signal<string | null>(null);
  const loading = signal(false);
  const selected = signal<string | null>(null);
  const load = async (offset = 0) => {
    loading.set(true);
    try {
      const l = await store.gitLog(LOG_PAGE, offset);
      commits.set(offset === 0 ? l.commits : [...commits(), ...l.commits]);
      next.set(l.next_offset ?? null);
      error.set(null);
    } catch (e) {
      error.set(message(e));
    }
    loading.set(false);
  };
  void load();
  const sel = computed(() => commits().find((c) => c.commit === selected()) ?? null);

  const list = (
    <Scroll testID="history-list" class="flex-1">
      <Each of={commits()}>
        {(c) => (
          <View
            testID={`commit-${c().short}`}
            role="button"
            accessibilityLabel={c().subject}
            onPress={() => selected.set(c().commit)}
            class={`flex-row items-center gap-2 px-3 h-7 hover:bg-accent ${selected() === c().commit ? "bg-accent" : ""}`}
          >
            <Mono size="xs" tone="review">{c().short}</Mono>
            <Mono size="sm" truncate class="flex-1">{c().subject}</Mono>
            <If when={!props.mobile()}>
              <Mono size="xs" tone="agent" truncate class="w-[100px]">{c().author}</Mono>
            </If>
            <Mono size="xs" tone="muted">{ago(c().date)}</Mono>
          </View>
        )}
      </Each>
      <If when={next() !== null}>
        <View class="p-3">
          <Button testID="history-more" label="Load more" size="sm" variant="outline" busy={loading()} onPress={() => void load(next()!)} />
        </View>
      </If>
      <If when={!loading() && commits().length === 0 && !error()}>
        <Mono size="xs" tone="muted" class="p-3">No commits yet.</Mono>
      </If>
    </Scroll>
  );

  const detail = (
    <View testID="commit-detail" class={`flex-col gap-1 p-3 ${props.mobile() ? "flex-1" : "w-[320px] border-l border-border"}`}>
      <If when={props.mobile()}>
        <IconButton testID="commit-back" icon="‹" label="Back" size="sm" onPress={() => selected.set(null)} />
      </If>
      <If when={sel()} else={<Mono size="xs" tone="muted">Pick a commit.</Mono>}>
        <Mono testID="commit-detail-subject" size="sm" bold>{sel()?.subject ?? ""}</Mono>
        <Mono size="xs" tone="review">{sel()?.commit ?? ""}</Mono>
        <Mono size="xs" tone="agent">{sel()?.author ?? ""}</Mono>
        <Mono size="xs" tone="muted">{sel()?.date ?? ""}</Mono>
        <If when={(sel()?.parents.length ?? 0) > 0}>
          <Mono size="xs" tone="muted">{`parents ${sel()?.parents.map((p) => p.slice(0, 7)).join(" ") ?? ""}`}</Mono>
        </If>
      </If>
    </View>
  );

  return (
    <View testID="history" class="flex-1 flex-col">
      <BranchPicker store={store} onSwitched={() => {
        void load();
        props.onSwitched();
      }} />
      <If when={error()}>
        <View testID="history-error" class="p-3">
          <Mono size="sm" tone="error">{error() ?? ""}</Mono>
        </View>
      </If>
      <View class="flex-1 flex-row">
        <If when={!props.mobile() || !sel()}>{list}</If>
        <If when={!props.mobile() || sel()}>{detail}</If>
      </View>
    </View>
  );
}

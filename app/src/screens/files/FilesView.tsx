// Files, Diff and Git (docs/design/README.md §5.4, mobile §6.4; screens.md §4).
// Segments: Files (files_list tree + grep + viewer; fallback: partial tree),
// Changes (git_status + git_diff with stage/commit; fallback: working tree `diff`),
// By Task (`report` commits + `diff {task}`), History (git_log + branches; fallback: task commits).
import { computed, signal, Text, View, Scroll } from "nsh";
import { DiffView, Editor, Input, TextView, Tree, type TreeItem } from "nsh/base";
import { Badge, Button, EmptyState, IconButton, Mono, SegmentedControl, TEXT_SIZE, type Segment } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";
import { FileBrowser, GitChanges, GitHistory, GrepPanel, gitStatusOf, StatusLetter, testKey } from "./GitViews";
import {
  buildTree,
  folderIds,
  globBase,
  isMarkdown,
  parseDiff,
  shortSha,
  toMemoryNodes,
  toTaskCommits,
  type DiffFile,
  type TaskCommit,
  type TreeEntryIn,
  type TreeNode,
} from "./model";

/** `files_read` cap (screens.md §4). */
const MAX_READ = 524288;
const MAX_DIFF = 1048576;

type Segm = "files" | "changes" | "tasks" | "history";
type Diffing = "unified" | "split";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Gap hint: a disabled feature, why, and the screens.md gap id. */
function GapHint(props: { text: string; gap: string; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-2 px-3 py-1.5">
      <Badge label={`⛔ ${props.gap}`} tone="muted" variant="outline" />
      <Mono size="xs" tone="muted" class="flex-1">{props.text}</Mono>
    </View>
  );
}


/** One changed file in a list: status letter, path, +A −R. */
function ChangeRow(props: { file: DiffFile; selected: boolean; onPress: () => void; testID: string }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.file.path}
      onPress={props.onPress}
      class={`flex-row items-center gap-2 px-3 h-7 hover:bg-accent ${props.selected ? "bg-accent" : ""}`}
    >
      <StatusLetter status={props.file.status} />
      <Mono size="sm" truncate class="flex-1">{props.file.path}</Mono>
      <Mono size="xs" tone="ok">{`+${props.file.added}`}</Mono>
      <Mono size="xs" tone="error">{`−${props.file.removed}`}</Mono>
    </View>
  );
}

const toItems = (nodes: TreeNode[]): TreeItem[] =>
  nodes.map((n) => (n.folder ? { id: n.id, label: n.label, children: toItems(n.children), expandable: true } : { id: n.id, label: n.label }));


export function FilesScreen(props: ScreenProps) {
  const store = props.store;
  const mobile = () => props.shell.layout() === "mobile";
  const segment = signal<Segm>(mobile() ? "changes" : "files");

  // --- working tree changes ---
  const changes = signal<DiffFile[]>([]);
  const changesError = signal<string | null>(null);
  const changesLoaded = signal(false);
  // 0.48 tools (an older host: the fallbacks below; `unsupported:` flips them off too).
  const listGone = signal(false);
  const useList = () => store.supports("files_list") && !listGone();
  const useGit = () => store.supports("git_status") && store.supports("git_diff");
  const useLog = () => store.supports("git_log");
  const useGrep = () => store.supports("grep");
  const grepOpen = signal(false);
  const statusOf = computed(() => {
    if (useGit() && store.gitStatus()) return gitStatusOf(store);
    return new Map(changes().map((f) => [f.path, f.status] as const));
  });
  const changedCount = () => (useGit() && store.gitStatus() ? statusOf().size : changes().length);

  // --- extra tree sources ---
  const memoryPaths = signal<string[]>([]);
  const opened = signal<string[]>([]);
  const commits = signal<TaskCommit[]>([]);
  const commitsError = signal<string | null>(null);

  const load = async () => {
    if (useGit()) store.refreshGit().catch(() => undefined);
    try {
      changes.set(parseDiff(await store.diff(undefined, MAX_DIFF)));
      changesError.set(null);
    } catch (e) {
      changesError.set(message(e));
    }
    changesLoaded.set(true);
    store
      .memorySearch(undefined, undefined, 200)
      .then((v) => memoryPaths.set(toMemoryNodes(v).flatMap((n) => n.about)))
      .catch(() => memoryPaths.set([]));
    try {
      commits.set(toTaskCommits(await store.report()));
      commitsError.set(null);
    } catch (e) {
      commitsError.set(message(e));
    }
  };
  void load();

  const treeEntries = computed<TreeEntryIn[]>(() => {
    const out: TreeEntryIn[] = [];
    const addGlob = (g: string) => {
      const b = globBase(g);
      if (b.path) out.push({ path: b.path, folder: b.isGlob });
    };
    for (const f of changes()) out.push({ path: f.path });
    for (const p of opened()) out.push({ path: p });
    for (const t of commits()) for (const p of t.touched) out.push({ path: p });
    for (const l of store.board()?.leases ?? []) addGlob(l.glob);
    for (const t of store.tasks()) if (Array.isArray(t.paths)) for (const g of t.paths as unknown[]) if (typeof g === "string") addGlob(g);
    for (const g of memoryPaths()) addGlob(g);
    return out;
  });
  const tree = computed(() => buildTree(treeEntries()));
  const expanded = signal<string[] | null>(null);
  const expandedIds = () => expanded() ?? folderIds(tree());

  // --- the viewer ---
  const selectedPath = signal<string | null>(null);
  const content = signal<string | null>(null);
  const contentError = signal<string | null>(null);
  const loadingFile = signal(false);
  const preview = signal(true);
  const showDiff = signal(false);
  const diffing = signal<Diffing>("unified");
  const wrap = signal(false);
  let readGen = 0;

  const openFile = async (path: string) => {
    selectedPath.set(path);
    showDiff.set(false);
    content.set(null);
    contentError.set(null);
    loadingFile.set(true);
    const gen = ++readGen;
    try {
      const text = await store.filesRead(path, MAX_READ);
      if (gen === readGen) content.set(text);
    } catch (e) {
      if (gen === readGen) contentError.set(message(e));
    }
    if (gen === readGen) loadingFile.set(false);
  };
  const closeFile = () => {
    readGen++;
    selectedPath.set(null);
  };

  // --- Open Path… ---
  const pathInput = signal("");
  const openPath = () => {
    const p = pathInput().trim().replace(/^\.\//, "");
    if (!p) return;
    if (!opened().includes(p)) opened.set([...opened(), p]);
    pathInput.set("");
    void openFile(p);
  };

  // --- Changes / By Task selection ---
  const selectedChange = signal<string | null>(null);
  const changeFile = computed(() => changes().find((f) => f.path === selectedChange()) ?? null);
  const selectedTask = signal<string | null>(null); // null = Uncommitted
  const taskPatch = signal<string>("");
  const taskError = signal<string | null>(null);
  let taskGen = 0;
  const openTask = async (id: string | null) => {
    selectedTask.set(id);
    taskError.set(null);
    const gen = ++taskGen;
    try {
      const patch = id === null ? await store.diff(undefined, MAX_DIFF) : await store.diff(id, MAX_DIFF);
      if (gen === taskGen) taskPatch.set(patch);
    } catch (e) {
      if (gen === taskGen) taskError.set(message(e));
    }
  };
  let taskLoaded = false;
  const setSegment = (id: Segm) => {
    segment.set(id);
    if (id === "tasks" && !taskLoaded) {
      taskLoaded = true;
      void openTask(selectedTask());
    }
  };
  const taskCommits = computed(() => commits().filter((t) => t.commit || t.touched.length > 0));

  const segments = (): Segment[] =>
    mobile()
      ? [
          { id: "changes", label: "Changes", badge: changedCount() || undefined, badgeTone: "warn" },
          { id: "tasks", label: "By task" },
          { id: "files", label: "Browse" },
          ...(useLog() ? [{ id: "history", label: "History" }] : []),
        ]
      : [
          { id: "files", label: "Files" },
          { id: "changes", label: "Changes", badge: changedCount() || undefined, badgeTone: "warn" },
          { id: "tasks", label: "By Task" },
          { id: "history", label: "History" },
        ];

  const project = () => (props.item.kind === "view" ? props.item.project : null) ?? store.currentProject() ?? null;

  // ------------------------------------------------------------ parts

  const header = (
    <View testID="files-header" class="flex-row flex-wrap items-center gap-3 px-3 py-2 border-b border-border">
      <Mono size="sm" bold>{project() ? `Files · ${project()}` : itemLabel(props.item)}</Mono>
      <SegmentedControl testID="files-seg" label="Files view" segments={segments()} value={segment()} onChange={(id) => setSegment(id as Segm)} size={mobile() ? "lg" : "md"} />
      <View class="flex-1" />
      <Mono testID="files-changed" size="xs" tone={changedCount() ? "warn" : "ok"}>
        {changesError() && !store.gitStatus() ? "status unknown" : changedCount() ? `${changedCount()} changed` : changesLoaded() ? "clean" : "…"}
      </Mono>
      <IconButton
        testID="files-search"
        icon="⌕"
        label={useGrep() ? "Search in files" : "Search in files (not available: the host has no grep tool)"}
        size="sm"
        selected={grepOpen()}
        disabled={!useGrep()}
        onPress={() => {
          grepOpen.set(!grepOpen());
          if (grepOpen()) setSegment("files");
        }}
      />
      <IconButton testID="files-refresh" icon="⟳" label="Refresh" size="sm" onPress={() => void load()} />
    </View>
  );

  const diffControls = (
    <View class="flex-row items-center gap-1">
      <SegmentedControl
        testID="diff-layout"
        label="Diff layout"
        segments={[
          { id: "unified", label: "Unified" },
          { id: "split", label: "Split" },
        ]}
        value={diffing()}
        onChange={(id) => diffing.set(id as Diffing)}
      />
      <IconButton testID="diff-wrap" icon="↩" label="Wrap lines" size="sm" selected={wrap()} onPress={() => wrap.set(!wrap())} />
    </View>
  );

  const patchView = (patch: () => string, testID: string) => (
    <DiffView
      testID={testID}
      class="flex-1"
      patch={patch()}
      layout={mobile() ? "unified" : diffing()}
      softWrap={wrap() || mobile()}
    />
  );

  // Files: the tree.
  const treePane = (
    <View testID="files-tree-pane" class={`flex-col ${mobile() ? "flex-1" : "w-[280px] border-r border-border"}`}>
      <If when={useList()}>
        <FileBrowser store={store} mobile={mobile} selected={selectedPath} onOpen={(p) => void openFile(p)} onUnsupported={() => listGone.set(true)} />
      </If>
      <If when={!useList()}>
      <Tree
        testID="files-tree"
        accessibilityLabel="Project files"
        class="flex-1"
        items={toItems(tree())}
        expanded={expandedIds()}
        onExpandedChange={(e) => expanded.set(e.expanded)}
        selected={selectedPath()}
        onItemPress={(e) => {
          if (!e.id.endsWith("/")) void openFile(e.id);
        }}
        itemClass="h-6 px-2 hover:bg-accent selected:bg-accent"
        renderItem={(entry) => (
          <View testID={`tree-${testKey(entry.id)}`} class="flex-row items-center gap-1.5" style={{ paddingLeft: entry.depth * 12 }}>
            <If
              when={entry.folder}
              else={<StatusLetter status={statusOf().get(entry.id)} />}
            >
              <Text class={`font-mono ${TEXT_SIZE.xs} text-status-info`}>{expandedIds().includes(entry.id) ? "▾" : "▸"}</Text>
            </If>
            <Text class={`font-mono ${TEXT_SIZE.sm} line-clamp-1 ${entry.folder ? "text-status-info" : "text-foreground"}`}>{entry.label}</Text>
          </View>
        )}
        empty={
          <View class="p-3">
            <Mono size="xs" tone="muted">No paths known yet. Open a path below.</Mono>
          </View>
        }
      />
      <GapHint testID="files-tree-gap" gap="G5" text="Partial tree: the host has no directory listing. Paths come from changes, tasks, leases and memory." />
      </If>
      <View class="flex-row items-center gap-1 px-2 py-2 border-t border-border">
        <Input
          testID="files-open-path"
          class={`flex-1 h-7 px-2 rounded-sm bg-muted font-mono ${TEXT_SIZE.sm} text-foreground`}
          placeholder="Open path… (e.g. src/lib.rs)"
          value={pathInput()}
          onChange={(e) => pathInput.set(e.value)}
          onSubmit={openPath}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button testID="files-open-path-go" label="Open" size="sm" variant="outline" onPress={openPath} />
      </View>
    </View>
  );

  const viewer = (
    <View testID="files-viewer" class="flex-1 flex-col">
      <If
        when={selectedPath()}
        else={<EmptyState testID="files-viewer-empty" glyph="▤" title="No file selected" message="Pick a file in the tree, or open a path." />}
      >
        <View class="flex-row items-center gap-2 px-3 h-9 border-b border-border">
          <If when={mobile()}>
            <IconButton testID="files-viewer-back" icon="‹" label="Back" size="sm" onPress={closeFile} />
          </If>
          <StatusLetter status={statusOf().get(selectedPath() ?? "")} />
          <Mono testID="files-viewer-path" size="sm" truncate class="flex-1">{selectedPath() ?? ""}</Mono>
          <If when={isMarkdown(selectedPath() ?? "") && !showDiff()}>
            <SegmentedControl
              testID="files-md-mode"
              label="Markdown view"
              segments={[
                { id: "preview", label: "Preview" },
                { id: "source", label: "Source" },
              ]}
              value={preview() ? "preview" : "source"}
              onChange={(id) => preview.set(id === "preview")}
            />
          </If>
          <If when={statusOf().has(selectedPath() ?? "")}>
            <IconButton testID="files-viewer-diff" icon="±" label="Show changes" size="sm" selected={showDiff()} onPress={() => showDiff.set(!showDiff())} />
          </If>
        </View>
        <If when={showDiff()}>
          {patchView(() => changes().find((f) => f.path === selectedPath())?.patch ?? "", "files-viewer-diffview")}
        </If>
        <If when={!showDiff()}>
          <If when={contentError()}>
            <View testID="files-viewer-error" class="p-3">
              <Mono size="sm" tone="error">{contentError() ?? ""}</Mono>
            </View>
          </If>
          <If when={loadingFile()}>
            <View class="p-3">
              <Mono size="sm" tone="muted">Loading…</Mono>
            </View>
          </If>
          <If when={content() !== null && isMarkdown(selectedPath() ?? "") && preview()}>
            <Scroll class="flex-1" contentClass="p-4">
              <TextView testID="files-viewer-markdown" markdown={content() ?? ""} selectable />
            </Scroll>
          </If>
          <If when={content() !== null && !(isMarkdown(selectedPath() ?? "") && preview())}>
            <Editor testID="files-viewer-source" class="flex-1" value={content() ?? ""} language={selectedPath() ?? undefined} readOnly lineNumbers softWrap={mobile()} />
          </If>
        </If>
      </If>
    </View>
  );

  const filesBody = (
    <View class="flex-1 flex-col">
      <If when={grepOpen() && useGrep() && (!mobile() || !selectedPath())}>
        <GrepPanel store={store} onOpen={(p) => void openFile(p)} onClose={() => grepOpen.set(false)} />
      </If>
      <View class="flex-1 flex-row">
        <If when={!mobile() || !selectedPath()}>{treePane}</If>
        <If when={!mobile() || selectedPath()}>{viewer}</If>
      </View>
    </View>
  );

  // Changes: list + DiffView.
  const changesList = (
    <Scroll testID="changes-list" class={mobile() ? "flex-1" : "w-[280px] border-r border-border"}>
      <Each of={changes()}>
        {(f) => (
          <ChangeRow
            testID={`change-${testKey(f().path)}`}
            file={f()}
            selected={selectedChange() === f().path}
            onPress={() => selectedChange.set(f().path)}
          />
        )}
      </Each>
    </Scroll>
  );
  const changesBody = (
    <View class="flex-1 flex-col">
      <If when={changesError()}>
        <View testID="changes-error" class="p-3">
          <Mono size="sm" tone="error">{changesError() ?? ""}</Mono>
        </View>
      </If>
      <If when={changesLoaded() && !changesError() && changes().length === 0}>
        <EmptyState
          testID="changes-empty"
          glyph="✓"
          title="No uncommitted changes"
          message="Recent task commits are in By Task."
          secondaryLabel="Open By Task"
          onSecondary={() => setSegment("tasks")}
        />
      </If>
      <If when={changes().length > 0}>
        <View class="flex-1 flex-row">
          <If when={!mobile() || !changeFile()}>{changesList}</If>
          <If when={!mobile() || changeFile()}>
            <View class="flex-1 flex-col">
              <View class="flex-row items-center gap-2 px-3 h-9 border-b border-border">
                <If when={mobile()}>
                  <IconButton testID="changes-back" icon="‹" label="Back" size="sm" onPress={() => selectedChange.set(null)} />
                </If>
                <Mono size="sm" truncate class="flex-1">{changeFile()?.path ?? `All changes (${changes().length} files)`}</Mono>
                <If when={changeFile()}>
                  <Button testID="changes-open-file" label="Open File" size="sm" variant="ghost" onPress={() => {
                    const p = changeFile()!.path;
                    segment.set("files");
                    void openFile(p);
                  }} />
                </If>
                <If when={!mobile()}>{diffControls}</If>
              </View>
              {patchView(() => changeFile()?.patch ?? changes().map((f) => f.patch).join(""), "changes-diff")}
            </View>
          </If>
        </View>
      </If>
    </View>
  );

  // By Task: Uncommitted + task commits, then that changeset.
  const taskRow = (id: string | null, label: string, sub: string, testID: string) => (
    <View
      testID={testID}
      role="button"
      accessibilityLabel={label}
      onPress={() => void openTask(id)}
      class={`flex-col px-3 py-1.5 hover:bg-accent ${selectedTask() === id ? "bg-accent" : ""}`}
    >
      <Mono size="sm" truncate>{label}</Mono>
      <If when={sub}>
        <Mono size="xs" tone="muted" truncate>{sub}</Mono>
      </If>
    </View>
  );
  const tasksBody = (
    <View class="flex-1 flex-row">
      <Scroll testID="task-commits" class={mobile() ? "w-full max-h-[40%] border-b border-border" : "w-[280px] border-r border-border"}>
        {taskRow(null, "● Uncommitted", changes().length ? `${changes().length} files` : "working tree", "task-commit-uncommitted")}
        <Each of={taskCommits()}>
          {(t) => taskRow(t().id, `${t().id}  ${t().title}`, [t().agent, shortSha(t().commit), `${t().touched.length} files`].filter(Boolean).join(" · "), `task-commit-${testKey(t().id)}`)}
        </Each>
        <If when={commitsError()}>
          <View class="p-3">
            <Mono size="xs" tone="error">{`report: ${commitsError()}`}</Mono>
          </View>
        </If>
      </Scroll>
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-2 px-3 h-9 border-b border-border">
          <Mono testID="task-diff-title" size="sm" truncate class="flex-1">
            {selectedTask() === null ? "Uncommitted changes" : `${selectedTask()} · ${taskCommits().find((t) => t.id === selectedTask())?.title ?? ""}`}
          </Mono>
          <If when={!mobile()}>{diffControls}</If>
        </View>
        <If when={taskError()}>
          <View class="p-3">
            <Mono size="sm" tone="error">{taskError() ?? ""}</Mono>
          </View>
        </If>
        <If when={!taskError() && taskPatch().trim() === ""}>
          <EmptyState testID="task-diff-empty" glyph="∅" title="No changes" />
        </If>
        <If when={!taskError() && taskPatch().trim() !== ""}>{patchView(() => taskPatch(), "task-diff")}</If>
      </View>
    </View>
  );

  // History: ⛔ G6; v1 lists per-task commits from `report`.
  const historyBody = (
    <View testID="history" class="flex-1 flex-col">
      <GapHint testID="history-gap" gap="G6" text="Git log, branches and stash are not available from the host API. Showing task commits from the team report." />
      <Scroll class="flex-1">
        <Each of={commits().filter((t) => t.commit)}>
          {(t) => (
            <View
              testID={`history-${testKey(t().id)}`}
              role="button"
              accessibilityLabel={t().title}
              onPress={() => {
                taskLoaded = true;
                segment.set("tasks");
                void openTask(t().id);
              }}
              class="flex-row items-center gap-2 px-3 h-7 hover:bg-accent"
            >
              <Mono size="xs" tone="review">{shortSha(t().commit)}</Mono>
              <Mono size="sm" truncate class="flex-1">{`${t().id}: ${t().title}`}</Mono>
              <If when={t().agent}>
                <Badge label={t().agent ?? ""} tone="agent" />
              </If>
            </View>
          )}
        </Each>
        <If when={!commits().some((t) => t.commit)}>
          <View class="p-3">
            <Mono size="xs" tone="muted">No task commits yet.</Mono>
          </View>
        </If>
      </Scroll>
    </View>
  );

  return (
    <View testID="screen-files" class="flex-1 flex-col bg-background">
      {header}
      <If when={segment() === "files"}>{filesBody}</If>
      <If when={segment() === "changes" && useGit()}>
        <GitChanges store={store} mobile={mobile} onOpenFile={(p) => {
          segment.set("files");
          void openFile(p);
        }} />
      </If>
      <If when={segment() === "changes" && !useGit()}>{changesBody}</If>
      <If when={segment() === "tasks"}>{tasksBody}</If>
      <If when={segment() === "history" && useLog()}>
        <GitHistory store={store} mobile={mobile} onSwitched={() => void load()} />
      </If>
      <If when={segment() === "history" && !useLog() && !mobile()}>{historyBody}</If>
    </View>
  );
}

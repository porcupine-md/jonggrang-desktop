// Files (v3: design/previews/v3/desktop-files.png, mobile-04-files-changes.png).
// Desktop: a "Changes +N −M" column (Working tree / By task / Commits) with the
// uncommitted files grouped by the task whose lease covers them and a Committed
// section, next to a diff pane (Unified | Split, Open in editor, lease/gate
// footer). The ▤ button browses the tree (files_list, or the partial tree, G5).
// Mobile: Changes · N / By task / Browse, a file card, an inline diff and a
// Phone: its own header (‹, centred "Changes" over project · machine · branch,
// ⋯), Changes · N / By task / Browse, a file card, then every changed file's diff
// one after another; the floating Prev · i of n · Next jumps between them.
// Stage / unstage / commit live in a Commit sheet (desktop "Commit…", phone ⋯)
// when the device may act (control or full mode); the branch picker sits in Commits.
import { computed, signal, Text, View, Scroll } from "nsh";
import { Button as BaseButton, Editor, Input, TextView, Tree, type TreeItem } from "nsh/base";
import {
  ActionButton,
  Badge,
  CardSheet,
  EmptyState,
  IconButton,
  InsetCard,
  Label,
  Menu,
  Mono,
  RoundButton,
  Sheet,
  StatusIndicator,
  TASK_STATUS,
  TEXT_SIZE,
  agentStatus,
  errorText,
  v3Status,
  type TaskStatus,
} from "../../ui";
import type { GitDiffFile } from "../../store";
import type { ScreenProps } from "../types";
import { CommitDetail, CommitList, createHistory } from "./CommitsView";
import { ErrorLine, FileBrowser, GrepPanel, StatusLetter, testKey } from "./GitViews";
import {
  buildTree,
  diffChanges,
  errorInfo,
  folderIds,
  globBase,
  groupChanges,
  isMarkdown,
  mergeChanges,
  orderedGroups,
  parseDiff,
  shortSha,
  splitPath,
  toMemoryNodes,
  toTaskCommits,
  type ChangeFile,
  type ChangeGroup,
  type DiffFile,
  type ErrorInfo,
  type TaskCommit,
  type TaskIn,
  type TreeEntryIn,
  type TreeNode,
} from "./model";
import { Counts, FileBadge, FileDiff, PathText, Segmented, type DiffLayout, type SegItem } from "./parts";

/** `files_read` cap (screens.md §4). */
const MAX_READ = 524288;
const MAX_DIFF = 1048576;
const HEAD_PAGES = 10;

type Segm = "changes" | "tasks" | "commits" | "browse";
/** What the diff pane shows: one file, one task's uncommitted files, or a task commit. */
type Sel = { kind: "file"; path: string } | { kind: "group"; key: string } | { kind: "task"; id: string } | null;

const message = errorText;
const groupKey = (g: ChangeGroup) => g.task ?? (g.agent ? `holder-${g.agent}` : "unleased");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const sum = (files: ChangeFile[], k: "added" | "removed") => files.reduce((a, f) => a + (f[k] ?? 0), 0);
const stateLabel = (s: string | null | undefined) => (s ? (TASK_STATUS[s as TaskStatus]?.label ?? s) : "");

const toItems = (nodes: TreeNode[]): TreeItem[] =>
  nodes.map((n) => (n.folder ? { id: n.id, label: n.label, children: toItems(n.children), expandable: true } : { id: n.id, label: n.label }));

interface PaneModel {
  title: string;
  /** The single file shown (Open in editor), else null. */
  path: string | null;
  owner: string;
  files: ChangeFile[];
  added: number;
  removed: number;
  agent: string | null;
  note: string;
  loading: boolean;
  error: string | null;
}

export function FilesScreen(props: ScreenProps) {
  const store = props.store;
  const mobile = () => props.shell.layout() === "mobile";
  const segment = signal<Segm>("changes");

  // --- host capabilities (an older host: the fallbacks; `unsupported:` flips files_list off) ---
  const listGone = signal(false);
  const useList = () => store.supports("files_list") && !listGone();
  const useGit = () => store.supports("git_status") && store.supports("git_diff");
  const useLog = () => store.supports("git_log");
  const useGrep = () => store.supports("grep");
  const canStage = () => store.canAct() && useGit();

  // --- working tree changes ---
  const headFiles = signal<GitDiffFile[]>([]);
  const oldChanges = signal<DiffFile[]>([]);
  const changesError = signal<string | null>(null);
  const changesLoaded = signal(false);
  const changes = computed<ChangeFile[]>(() => (useGit() ? mergeChanges(store.gitStatus(), headFiles()) : diffChanges(oldChanges())));
  const groups = computed(() => orderedGroups(groupChanges(changes(), store.board()?.leases ?? [], store.tasks() as TaskIn[])));
  /** Every changed file in list order: by task group, then modified before added (never staged-first). */
  const ordered = computed(() => groups().flatMap((g) => g.files));
  const groupOf = (path: string) => groups().find((g) => g.files.some((f) => f.path === path)) ?? null;
  const totalAdded = () => sum(changes(), "added");
  const totalRemoved = () => sum(changes(), "removed");

  // --- task commits (`report`) ---
  const commits = signal<TaskCommit[]>([]);
  const commitsError = signal<string | null>(null);
  const taskStatus = (t: TaskCommit) => t.status ?? (store.tasks().find((x) => x.id === t.id)?.status as string | undefined) ?? null;
  const committed = computed(() => commits().filter((t) => t.commit));
  const memoryPaths = signal<string[]>([]);

  const loadHead = async () => {
    const all: GitDiffFile[] = [];
    let offset = 0;
    for (let i = 0; i < HEAD_PAGES; i++) {
      const d = await store.gitDiff({ against: "head", offset });
      all.push(...d.files);
      if (d.next_offset == null) break;
      offset = d.next_offset;
    }
    headFiles.set(all);
  };
  const loadChanges = async () => {
    try {
      if (useGit()) {
        await store.refreshGit();
        await loadHead();
      } else {
        oldChanges.set(parseDiff(await store.diff(undefined, MAX_DIFF)));
      }
      changesError.set(null);
    } catch (e) {
      changesError.set(message(e));
    }
    changesLoaded.set(true);
  };
  const load = async () => {
    await loadChanges();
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

  // --- stage / unstage / commit (hidden in read-only mode) ---
  const actionError = signal<ErrorInfo | null>(null);
  const busyPaths = signal<string[]>([]);
  const toggleStage = async (f: ChangeFile) => {
    busyPaths.set([...busyPaths(), f.path]);
    actionError.set(null);
    try {
      if (f.unstaged) await store.gitStage([f.path]);
      else await store.gitUnstage([f.path]);
    } catch (err) {
      actionError.set(errorInfo(err));
    }
    busyPaths.set(busyPaths().filter((p) => p !== f.path));
    await loadChanges();
  };
  const commitMsg = signal("");
  const committing = signal(false);
  const committedSha = signal<string | null>(null);
  const stagedCount = computed(() => changes().filter((f) => f.staged).length);
  const commit = async () => {
    const msg = commitMsg().trim();
    if (!msg || stagedCount() === 0 || committing()) return;
    committing.set(true);
    actionError.set(null);
    committedSha.set(null);
    try {
      const r = (await store.gitCommit(msg)) as { short?: string; commit?: string } | null;
      commitMsg.set("");
      committedSha.set(r?.short ?? r?.commit?.slice(0, 7) ?? "done");
    } catch (err) {
      actionError.set(errorInfo(err));
    }
    committing.set(false);
    await loadChanges();
  };

  // --- the diff pane selection ---
  const sel = signal<Sel>(null);
  const taskFiles = signal<ChangeFile[]>([]);
  const taskError = signal<string | null>(null);
  const taskLoading = signal(false);
  let taskGen = 0;
  const openTask = async (id: string) => {
    sel.set({ kind: "task", id });
    taskError.set(null);
    taskLoading.set(true);
    taskFiles.set([]);
    const gen = ++taskGen;
    try {
      const patch = await store.diff(id, MAX_DIFF);
      if (gen === taskGen) taskFiles.set(diffChanges(parseDiff(patch)));
    } catch (e) {
      if (gen === taskGen) taskError.set(message(e));
    }
    if (gen === taskGen) taskLoading.set(false);
  };
  /** The selection, or the first changed file (desktop Working tree). */
  const effectiveSel = computed<Sel>(() => {
    const s = sel();
    if (s?.kind === "file" && changes().some((f) => f.path === s.path)) return s;
    if (s?.kind === "group" && groups().some((g) => groupKey(g) === s.key)) return s;
    if (s?.kind === "task") return s;
    const first = ordered()[0];
    return first ? { kind: "file", path: first.path } : null;
  });
  const agentNote = (g: ChangeGroup | null, many: boolean) => {
    if (g?.task && g.agent) return `${g.agent} leases ${g.glob ?? "these files"} · commits when ${g.task} passes its gate`;
    if (g?.agent) return `${g.agent} leases ${g.glob ?? "these files"}`;
    return many ? "No task leases these files" : "No task leases this file";
  };
  const pane = computed<PaneModel | null>(() => {
    const s = effectiveSel();
    if (!s) return null;
    if (s.kind === "file") {
      const f = changes().find((x) => x.path === s.path)!;
      const g = groupOf(f.path);
      return {
        title: f.path,
        path: f.path,
        owner: g?.task ? [g.agent, g.title].filter(Boolean).join(" · ") : (g?.agent ?? "not leased"),
        files: [f],
        added: f.added ?? 0,
        removed: f.removed ?? 0,
        agent: g?.agent ?? null,
        note: agentNote(g, false),
        loading: false,
        error: null,
      };
    }
    if (s.kind === "group") {
      const g = groups().find((x) => groupKey(x) === s.key)!;
      return {
        title: g.title,
        path: null,
        owner: [g.agent, plural(g.files.length, "file"), "uncommitted"].filter(Boolean).join(" · "),
        files: g.files,
        added: sum(g.files, "added"),
        removed: sum(g.files, "removed"),
        agent: g.agent,
        note: agentNote(g, true),
        loading: false,
        error: null,
      };
    }
    const t = commits().find((x) => x.id === s.id);
    const files = taskFiles();
    return {
      title: t?.title ?? s.id,
      path: null,
      owner: [t?.agent, s.id].filter(Boolean).join(" · "),
      files,
      added: sum(files, "added"),
      removed: sum(files, "removed"),
      agent: t?.agent ?? null,
      note: [shortSha(t?.commit ?? null), t?.agent, stateLabel(t ? taskStatus(t) : null)].filter(Boolean).join(" · "),
      loading: taskLoading(),
      error: taskError(),
    };
  });
  const agentV3 = (name: string | null) => v3Status(agentStatus(name ? (store.board()?.agents.find((a) => a.name === name)?.status ?? null) : null));
  const layout = signal<DiffLayout>("unified");
  const openAgent = (name: string) => props.shell.open({ kind: "agent", name, project: project() });

  // --- Browse: the tree and the viewer ---
  const opened = signal<string[]>([]);
  const grepOpen = signal(false);
  const statusOf = computed(() => new Map(changes().map((f) => [f.path, f.status] as const)));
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

  const selectedPath = signal<string | null>(null);
  const content = signal<string | null>(null);
  const contentError = signal<string | null>(null);
  const loadingFile = signal(false);
  const preview = signal(true);
  let readGen = 0;
  const openFile = async (path: string) => {
    selectedPath.set(path);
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
  const openInEditor = (path: string) => {
    segment.set("browse");
    void openFile(path);
  };
  const pathInput = signal("");
  const openPath = () => {
    const p = pathInput().trim().replace(/^\.\//, "");
    if (!p) return;
    if (!opened().includes(p)) opened.set([...opened(), p]);
    pathInput.set("");
    void openFile(p);
  };

  // --- Commits ---
  const history = createHistory(store, useLog);
  let historyLoaded = false;
  const setSegment = (id: Segm) => {
    segment.set(id);
    if (id === "commits" && !historyLoaded) {
      historyLoaded = true;
      void history.load();
    }
  };

  // --- mobile: every file's diff one after another; Prev / Next jump between them ---
  const mIndex = signal(0);
  const mPos = () => Math.min(mIndex(), Math.max(0, ordered().length - 1));
  const sectionRefs = new Map<string, { reveal(o?: { vertical?: "start" | "end" | "nearest"; animated?: boolean }): void }>();
  const sectionTops = new Map<string, number>();
  let diffTop = 0;
  /** Until then, scroll events come from a jump and do not move the position. */
  let jumpUntil = 0;
  const jumpTo = (i: number) => {
    const files = ordered();
    if (!files.length) return;
    const n = Math.max(0, Math.min(files.length - 1, i));
    mIndex.set(n);
    jumpUntil = Date.now() + 700;
    sectionRefs.get(files[n].path)?.reveal({ vertical: "start" });
  };
  const onDiffScroll = (y: number) => {
    if (Date.now() < jumpUntil) return;
    const files = ordered();
    let at = 0;
    files.forEach((f, i) => {
      const top = sectionTops.get(f.path);
      if (top !== undefined && diffTop + top <= y + 48) at = i;
    });
    if (at !== mIndex()) mIndex.set(at);
  };

  // --- the Commit sheet (desktop "Commit…", phone ⋯) ---
  const commitOpen = signal(false);
  const machine = () => store.conn().machine ?? null;
  const branch = () => store.gitStatus()?.branch ?? null;

  const project = () => (props.item.kind === "view" ? props.item.project : null) ?? store.currentProject() ?? null;

  const desktopSegments: SegItem[] = [
    { id: "changes", label: "Working tree" },
    { id: "tasks", label: "By task" },
    { id: "commits", label: "Commits" },
  ];
  const mobileSegments = (): SegItem[] => [
    { id: "changes", label: changes().length ? `Changes · ${changes().length}` : "Changes" },
    { id: "tasks", label: "By task" },
    { id: "browse", label: "Browse" },
  ];

  // ------------------------------------------------------------ parts

  const stageButton = (f: () => ChangeFile) => (
    <If when={canStage() && f().status !== "conflict"}>
      <IconButton
        testID={`${f().unstaged ? "stage" : "unstage"}-${testKey(f().path)}`}
        icon={f().unstaged ? "+" : "−"}
        label={f().unstaged ? `Stage ${f().path}` : `Unstage ${f().path}`}
        size="sm"
        disabled={busyPaths().includes(f().path)}
        onPress={() => void toggleStage(f())}
      />
    </If>
  );

  const stagedMark = (f: () => ChangeFile) => (
    <If when={useGit() && f().staged}>
      <Label testID={`staged-${testKey(f().path)}`} size="sm" tone="green">{f().unstaged ? "partly staged" : "staged"}</Label>
    </If>
  );

  /** A desktop file row: badge, name, folder muted, +/-, stage. */
  const fileRow = (f: () => ChangeFile) => (
    <View
      testID={`change-${testKey(f().path)}`}
      role="button"
      accessibilityLabel={f().path}
      onPress={() => sel.set({ kind: "file", path: f().path })}
      class={`mx-2 flex-row items-center gap-2 px-2 h-7 rounded-[6px] hover:bg-raised ${effectiveSel()?.kind === "file" && (effectiveSel() as { path: string }).path === f().path ? "bg-raised" : ""}`}
    >
      <FileBadge status={f().status} />
      <Label tone="strong" medium truncate class="shrink">{splitPath(f().path).name}</Label>
      <Label size="sm" tone="faint" truncate class="flex-1">{splitPath(f().path).dir}</Label>
      <Counts added={f().added} removed={f().removed} />
    </View>
  );

  const groupHeader = (g: () => ChangeGroup) => (
    <View
      testID={`change-group-${testKey(groupKey(g()))}`}
      role="button"
      accessibilityLabel={g().title}
      onPress={() => sel.set({ kind: "group", key: groupKey(g()) })}
      class="flex-row items-center gap-1.5 px-4 pt-3 pb-1"
    >
      <Label size="sm" medium truncate class="shrink">{g().title}</Label>
      <Label size="sm" tone="faint" truncate class="flex-1">{[g().agent, plural(g().files.length, "file")].filter(Boolean).join(" · ")}</Label>
    </View>
  );

  const committedRow = (t: () => TaskCommit) => (
    <View
      testID={`committed-${testKey(t().id)}`}
      role="button"
      accessibilityLabel={t().title}
      onPress={() => void openTask(t().id)}
      class={`mx-2 flex-row items-start gap-3 px-2 py-1.5 rounded-[6px] hover:bg-raised ${effectiveSel()?.kind === "task" && (effectiveSel() as { id: string }).id === t().id ? "bg-raised" : ""}`}
    >
      <Text class="font-mono text-[12px] leading-[18px] text-tone-blue">{shortSha(t().commit)}</Text>
      <View class="flex-1 flex-col">
        <Label tone="strong" truncate>{t().title}</Label>
        <Label size="sm" tone="faint" truncate>{[t().agent, stateLabel(taskStatus(t()))].filter(Boolean).join(" · ")}</Label>
      </View>
    </View>
  );

  const changesState = () => (
    <View class="flex-col">
      <If when={changesError()}>
        <Label testID="changes-error" class="px-4 py-2" size="sm" tone="red">{changesError() ?? ""}</Label>
      </If>
      <If when={changesLoaded() && !changesError() && changes().length === 0}>
        <View testID="changes-empty" class="flex-col gap-0.5 px-4 py-3">
          <Label tone="strong" medium>Working tree clean</Label>
          <Label size="sm" tone="muted">Task commits are listed below and in By task.</Label>
        </View>
      </If>
    </View>
  );

  /** One file of the Commit sheet: badge, path, staged mark, stage / unstage. */
  const stageRow = (f: () => ChangeFile) => (
    <View testID={`commit-file-${testKey(f().path)}`} class="flex-row items-center gap-2 h-9">
      <FileBadge status={f().status} />
      <PathText path={f().path} />
      {stagedMark(f)}
      <Counts added={f().added} removed={f().removed} />
      {stageButton(f)}
    </View>
  );

  /** Stage / unstage, message, Commit: the body of the Commit sheet. */
  const commitBody = () => (
    <View testID="commit-box" class="flex-col gap-2">
      <Label size="sm" tone="muted">{stagedCount() ? `${plural(stagedCount(), "file")} staged` : "Stage the files to commit."}</Label>
      <View class="flex-col">
        <Each of={ordered()}>{(f) => stageRow(f)}</Each>
      </View>
      <Input
        testID="commit-message"
        class={`${mobile() ? "h-10" : "h-8"} px-2 rounded-[6px] bg-surface font-sans text-[13px] text-foreground`}
        placeholder={stagedCount() ? `Commit message (${plural(stagedCount(), "staged file")})` : "Stage files to commit"}
        value={commitMsg()}
        onChange={(e) => commitMsg.set(e.value)}
        onSubmit={() => void commit()}
      />
      <View class="flex-row items-center gap-2">
        <ActionButton
          testID="commit-go"
          label="Commit"
          kind="primary"
          busy={committing()}
          disabled={!commitMsg().trim() || stagedCount() === 0 || committing()}
          onPress={() => void commit()}
        />
        <If when={committing()}>
          <Label testID="commit-pending" size="sm" tone="amber" class="flex-1">{store.mode() !== "full" ? "Waiting for approval on host…" : "Committing…"}</Label>
        </If>
        <If when={!committing() && committedSha()}>
          <Label testID="commit-done" size="sm" tone="green" class="flex-1">{`Committed ${committedSha() ?? ""}`}</Label>
        </If>
      </View>
      <If when={actionError()}>
        <ErrorLine testID="changes-action-error" error={actionError()!} />
      </If>
    </View>
  );

  const commitSheet = () => (
    <If when={canStage()}>
      <If when={mobile()}>
        <CardSheet testID="commit-sheet" open={commitOpen()} onClose={() => commitOpen.set(false)} title="Commit" detents={[{ fraction: 0.6 }, "large"] as any}>
          <Scroll class="flex-1">{commitBody()}</Scroll>
        </CardSheet>
      </If>
      <If when={!mobile()}>
        <Sheet testID="commit-sheet" side="right" open={commitOpen()} onClose={() => commitOpen.set(false)} title="Commit">
          <Scroll class="flex-1" contentClass="p-4">{commitBody()}</Scroll>
        </Sheet>
      </If>
    </If>
  );

  // Working tree list (desktop column).
  const workingList = (
    <Scroll testID="changes-list" class="flex-1" contentClass="pb-3">
      {changesState()}
      <Each of={groups()}>
        {(g) => (
          <View class="flex-col">
            {groupHeader(g)}
            <Each of={g().files}>{(f) => fileRow(f)}</Each>
          </View>
        )}
      </Each>
      <If when={committed().length > 0}>
        <View testID="committed" class="flex-col">
          <View class="flex-row items-center px-4 pt-4 pb-1">
            <Label size="sm" medium>Committed</Label>
          </View>
          <Each of={committed()}>{(t) => committedRow(t)}</Each>
        </View>
      </If>
      <If when={commitsError()}>
        <Label class="px-4 py-2" size="sm" tone="red">{`report: ${commitsError()}`}</Label>
      </If>
    </Scroll>
  );

  /** A task row of By task: uncommitted group or task commit. */
  const groupRow = (g: () => ChangeGroup) => (
    <View
      testID={`task-group-${testKey(groupKey(g()))}`}
      role="button"
      accessibilityLabel={g().title}
      onPress={() => sel.set({ kind: "group", key: groupKey(g()) })}
      class={`${mobile() ? "px-3 py-2 border-b border-hairline" : "mx-2 px-2 py-1.5 rounded-[6px] hover:bg-raised"} flex-row items-center gap-3 ${effectiveSel()?.kind === "group" && (effectiveSel() as { key: string }).key === groupKey(g()) ? "bg-raised" : ""}`}
    >
      <View class="flex-1 flex-col">
        <Label tone="strong" medium truncate>{g().title}</Label>
        <Label size="sm" tone="faint" truncate>{[g().agent, plural(g().files.length, "file"), "uncommitted"].filter(Boolean).join(" · ")}</Label>
      </View>
      <Counts added={sum(g().files, "added")} removed={sum(g().files, "removed")} />
    </View>
  );

  const taskList = () => (
    <View class="flex-col">
      <If when={groups().length > 0}>
        <Label class="px-4 pt-3 pb-1" size="sm" medium>Uncommitted</Label>
        <Each of={groups()}>{(g) => groupRow(g)}</Each>
      </If>
      <If when={committed().length > 0}>
        <Label class="px-4 pt-4 pb-1" size="sm" medium>Committed</Label>
        <Each of={committed()}>{(t) => committedRow(t)}</Each>
      </If>
      <If when={groups().length === 0 && committed().length === 0}>
        <Label testID="task-empty" class="px-4 py-3" size="sm" tone="muted">No uncommitted changes and no task commits yet.</Label>
      </If>
    </View>
  );

  /** The files of the pane, stacked (a per-file header when there is more than one). */
  const diffStack = (compact: boolean) => (
    <View class="flex-col">
      <If when={pane()?.error}>
        <Label testID="diff-error" class="p-4" size="sm" tone="red">{pane()?.error ?? ""}</Label>
      </If>
      <If when={pane()?.loading}>
        <Label class="p-4" size="sm" tone="muted">Loading…</Label>
      </If>
      <If when={pane() && !pane()!.loading && !pane()!.error && pane()!.files.length === 0}>
        <Label testID="diff-empty" class="p-4" size="sm" tone="muted">No changes.</Label>
      </If>
      <Each of={pane()?.files ?? []}>
        {(f) => (
          <View class="flex-col">
            <If when={(pane()?.files.length ?? 0) > 1}>
              <View class="flex-row items-center gap-2 px-4 h-8 bg-surface border-b border-hairline">
                <FileBadge status={f().status} />
                <PathText path={f().path} />
                <Counts added={f().added} removed={f().removed} />
              </View>
            </If>
            <FileDiff file={f()} layout={compact ? "unified" : layout()} compact={compact} />
          </View>
        )}
      </Each>
    </View>
  );

  const diffPane = (
    <View testID="diff-pane" class="flex-1 flex-col">
      <If when={pane()} else={<EmptyState testID="diff-pane-empty" glyph="±" title="No change selected" message="Pick a file, a task or a commit." />}>
        <View class="flex-row items-center gap-3 px-4 h-11 border-b border-hairline">
          <Text testID="diff-path" class="shrink font-mono text-[13px] leading-[18px] font-semibold text-strong line-clamp-1">{pane()?.title ?? ""}</Text>
          <Label testID="diff-owner" size="sm" tone="muted" truncate class="shrink">{pane()?.owner ?? ""}</Label>
          <Counts testID="diff-counts" added={pane()?.added ?? 0} removed={pane()?.removed ?? 0} />
          <View class="flex-1" />
          <Segmented
            testID="diff-layout"
            label="Diff layout"
            fill={false}
            items={[
              { id: "unified", label: "Unified" },
              { id: "split", label: "Split" },
            ]}
            value={layout()}
            onChange={(id) => layout.set(id as DiffLayout)}
          />
          <If when={pane()?.path}>
            <ActionButton testID="diff-open-editor" label="Open in editor" kind="neutral" onPress={() => openInEditor(pane()!.path!)} />
          </If>
        </View>
        <Scroll testID="diff-scroll" class="flex-1">{diffStack(false)}</Scroll>
        <View testID="diff-footer" class="flex-row items-center gap-2 px-4 h-9 border-t border-hairline">
          <If when={pane()?.agent && agentV3(pane()!.agent) === "working"}>
            <StatusIndicator status="working" />
          </If>
          <Label testID="diff-footer-note" size="sm" tone="muted" truncate class="flex-1">{pane()?.note ?? ""}</Label>
          <If when={pane()?.agent}>
            <ActionButton testID="diff-open-agent" label={`Open ${pane()?.agent ?? ""}`} trailing="›" kind="ghost" onPress={() => openAgent(pane()!.agent!)} />
          </If>
        </View>
      </If>
    </View>
  );

  // Browse: the tree (column on desktop, page on mobile) and the viewer.
  const treePane = () => (
    <View testID="files-tree-pane" class="flex-1 flex-col">
      <If when={grepOpen() && useGrep()}>
        <GrepPanel store={store} onOpen={(p) => void openFile(p)} onClose={() => grepOpen.set(false)} />
      </If>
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
          itemClass="h-6 px-2 hover:bg-raised selected:bg-raised"
          renderItem={(entry) => (
            <View testID={`tree-${testKey(entry.id)}`} class="flex-row items-center gap-1.5" style={{ paddingLeft: entry.depth * 12 }}>
              <If when={entry.folder} else={<StatusLetter status={statusOf().get(entry.id)} />}>
                <Text class={`font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{expandedIds().includes(entry.id) ? "▾" : "▸"}</Text>
              </If>
              <Text class={`font-mono ${TEXT_SIZE.sm} line-clamp-1 ${entry.folder ? "text-muted-foreground" : "text-foreground"}`}>{entry.label}</Text>
            </View>
          )}
          empty={
            <View class="p-3">
              <Label size="sm" tone="muted">No paths known yet. Open a path below.</Label>
            </View>
          }
        />
        <View testID="files-tree-gap" class="flex-row items-center gap-2 px-3 py-1.5">
          <Badge label="⛔ G5" tone="muted" variant="outline" />
          <Label size="sm" tone="muted" class="flex-1">Partial tree: the host has no directory listing. Paths come from changes, tasks, leases and memory.</Label>
        </View>
      </If>
      <View class="flex-row items-center gap-1 px-2 py-2 border-t border-hairline">
        <Input
          testID="files-open-path"
          class={`flex-1 h-7 px-2 rounded-[6px] bg-surface font-mono ${TEXT_SIZE.sm} text-foreground`}
          placeholder="Open path… (e.g. src/lib.rs)"
          value={pathInput()}
          onChange={(e) => pathInput.set(e.value)}
          onSubmit={openPath}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <ActionButton testID="files-open-path-go" label="Open" kind="neutral" onPress={openPath} />
      </View>
    </View>
  );

  const viewer = () => (
    <View testID="files-viewer" class="flex-1 flex-col">
      <If when={selectedPath()} else={<EmptyState testID="files-viewer-empty" glyph="▤" title="No file selected" message="Pick a file in the tree, or open a path." />}>
        <View class="flex-row items-center gap-2 px-4 h-11 border-b border-hairline">
          <If when={mobile()}>
            <IconButton testID="files-viewer-back" icon="‹" label="Back" size="sm" onPress={closeFile} />
          </If>
          <StatusLetter status={statusOf().get(selectedPath() ?? "")} />
          <Mono testID="files-viewer-path" size="sm" truncate class="flex-1">{selectedPath() ?? ""}</Mono>
          <If when={isMarkdown(selectedPath() ?? "")}>
            <Segmented
              testID="files-md-mode"
              label="Markdown view"
              fill={false}
              items={[
                { id: "preview", label: "Preview" },
                { id: "source", label: "Source" },
              ]}
              value={preview() ? "preview" : "source"}
              onChange={(id) => preview.set(id === "preview")}
            />
          </If>
          <If when={statusOf().has(selectedPath() ?? "")}>
            <ActionButton
              testID="files-viewer-diff"
              label="Show changes"
              kind="ghost"
              onPress={() => {
                sel.set({ kind: "file", path: selectedPath()! });
                segment.set("changes");
                jumpTo(Math.max(0, ordered().findIndex((f) => f.path === selectedPath())));
              }}
            />
          </If>
        </View>
        <If when={contentError()}>
          <Label testID="files-viewer-error" class="p-4" size="sm" tone="red">{contentError() ?? ""}</Label>
        </If>
        <If when={loadingFile()}>
          <Label class="p-4" size="sm" tone="muted">Loading…</Label>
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
    </View>
  );

  // ------------------------------------------------------------ desktop

  const desktop = (
    <View class="flex-1 flex-row">
      <View testID="changes-column" class="w-[340px] flex-col border-r border-hairline">
        <View class="flex-row items-center gap-1 px-4 pt-4 pb-2">
          <Label testID="changes-title" size="xl" tone="strong" class="flex-1">{segment() === "browse" ? "Files" : "Changes"}</Label>
          <Counts testID="changes-total" added={totalAdded()} removed={totalRemoved()} />
          <If when={canStage() && changes().length > 0}>
            <ActionButton testID="commit-open" label="Commit…" kind="ghost" size="sm" onPress={() => commitOpen.set(true)} />
          </If>
          <IconButton
            testID="files-browse"
            icon="▤"
            label="Browse files"
            size="sm"
            selected={segment() === "browse"}
            onPress={() => setSegment(segment() === "browse" ? "changes" : "browse")}
          />
          <IconButton
            testID="files-search"
            icon="⌕"
            label={useGrep() ? "Search in files" : "Search in files (not available: the host has no grep tool)"}
            size="sm"
            selected={grepOpen()}
            disabled={!useGrep()}
            onPress={() => {
              grepOpen.set(!grepOpen());
              if (grepOpen()) setSegment("browse");
            }}
          />
          <IconButton testID="files-refresh" icon="⟳" label="Refresh" size="sm" onPress={() => void load()} />
        </View>
        <View class="px-4 pb-2">
          <Segmented testID="files-seg" label="Files view" items={desktopSegments} value={segment()} onChange={(id) => setSegment(id as Segm)} />
        </View>
        <If when={segment() === "changes"}>
          {workingList}
        </If>
        <If when={segment() === "tasks"}>
          <Scroll testID="task-list" class="flex-1" contentClass="pb-3">{taskList()}</Scroll>
        </If>
        <If when={segment() === "commits"}>
          <CommitList history={history} useLog={useLog} taskCommits={commits} />
        </If>
        <If when={segment() === "browse"}>{treePane()}</If>
      </View>
      <If when={segment() === "changes" || segment() === "tasks"}>{diffPane}</If>
      <If when={segment() === "commits"}>
        <CommitDetail store={store} history={history} useLog={useLog} taskCommits={commits} layout={layout} onSwitched={() => void load()} />
      </If>
      <If when={segment() === "browse"}>{viewer()}</If>
    </View>
  );

  // ------------------------------------------------------------ mobile

  /** A mobile file row: big badge, path (folder muted), agent, +/- (staging is in the Commit sheet). */
  const mobileRow = (f: () => ChangeFile, i: () => number) => (
    <View
      testID={`change-${testKey(f().path)}`}
      role="button"
      accessibilityLabel={f().path}
      onPress={() => jumpTo(i())}
      class={`flex-row items-center gap-3 px-3 py-2 ${i() < ordered().length - 1 ? "border-b border-hairline" : ""} ${mPos() === i() ? "bg-raised" : ""}`}
    >
      <FileBadge status={f().status} large />
      <View class="flex-1 flex-col">
        <PathText path={f().path} />
        <Label size="sm" tone="faint" truncate>{groupOf(f().path)?.agent ?? "not leased"}</Label>
      </View>
      <Counts added={f().added} removed={f().removed} />
    </View>
  );

  const ownerOf = (path: string) => {
    const g = groupOf(path);
    return g?.task ? [g.agent, g.task].filter(Boolean).join(" · ") : (g?.agent ?? "not leased");
  };

  /** One file of the continuous phone diff: its name line, then its hunks. */
  const mobileSection = (f: () => ChangeFile, i: () => number) => (
    <View
      testID={`mobile-diff-${testKey(f().path)}`}
      ref={(n) => sectionRefs.set(f().path, n)}
      onLayout={(e) => sectionTops.set(f().path, e.bounds.origin.y)}
      class="flex-col gap-2"
    >
      <View class="flex-row items-center gap-2 pt-1">
        <Text testID={`mobile-diff-name-${testKey(f().path)}`} class="shrink font-mono text-[15px] leading-[20px] font-semibold text-strong line-clamp-1">{splitPath(f().path).name}</Text>
        <If when={i() === 0} else={<Counts added={f().added} removed={f().removed} />}>
          <Label size="sm" tone="muted" truncate class="shrink">{ownerOf(f().path)}</Label>
        </If>
        <View class="flex-1" />
        <If when={i() === 0}>
          <Label size="sm" tone="blue">Unified</Label>
        </If>
      </View>
      <View class="flex-col overflow-hidden rounded-[12px] bg-surface">
        <FileDiff file={f()} layout="unified" compact testID={`mobile-diff-body-${testKey(f().path)}`} />
      </View>
    </View>
  );

  const mobileChanges = (
    <View class="flex-1">
      <Scroll testID="mobile-changes" class="flex-1" contentClass="px-4 pb-24 gap-3" onScroll={(e) => onDiffScroll(e.offset.y)} scrollEventThrottle={50}>
        {changesState()}
        <If when={ordered().length > 0}>
          <InsetCard testID="changes-list">
            <Each of={ordered()}>{(f, i) => mobileRow(f, i)}</Each>
          </InsetCard>
          <View testID="mobile-diff" class="flex-col gap-4" onLayout={(e) => (diffTop = e.bounds.origin.y)}>
            <Each of={ordered()}>{(f, i) => mobileSection(f, i)}</Each>
          </View>
        </If>
      </Scroll>
      <If when={ordered().length > 1}>
        <View class="absolute bottom-4 left-0 right-0 items-center">
          <View testID="diff-nav" class="flex-row items-center gap-1 p-1 rounded-full bg-raised">
            <BaseButton
              testID="diff-prev"
              accessibilityLabel="Previous file"
              disabled={mPos() === 0}
              onPress={() => jumpTo(mPos() - 1)}
              class={`h-10 px-4 flex-row items-center rounded-full ${mPos() === 0 ? "opacity-50" : ""}`}
            >
              <Label tone="muted">‹ Prev</Label>
            </BaseButton>
            <Label testID="diff-pos" tone="muted" class="px-2">{`${mPos() + 1} of ${ordered().length}`}</Label>
            <BaseButton
              testID="diff-next"
              accessibilityLabel="Next file"
              disabled={mPos() >= ordered().length - 1}
              onPress={() => jumpTo(mPos() + 1)}
              class={`h-10 px-4 flex-row items-center rounded-full bg-surface1 ${mPos() >= ordered().length - 1 ? "opacity-50" : ""}`}
            >
              <Label tone="strong" medium>Next ›</Label>
            </BaseButton>
          </View>
        </View>
      </If>
    </View>
  );

  const moreItems = () => [
    ...(canStage() && changes().length > 0 ? [{ id: "commit", label: "Commit…" }] : []),
    { id: "refresh", label: "Refresh" },
  ];
  const onMore = (id: string) => {
    if (id === "commit") commitOpen.set(true);
    else if (id === "refresh") void load();
  };

  /** The phone header (design v3 mobile-04): ‹, centred title over project · machine · branch, ⋯. */
  const mobileHeader = () => (
    <View testID="files-header" class="flex-row items-center gap-2 px-3 pt-1 pb-2">
      <RoundButton testID="files-back" label="Back" onPress={props.shell.back}>
        <Text class="font-sans text-[22px] leading-[24px] text-strong">‹</Text>
      </RoundButton>
      <View class="flex-1 flex-col items-center">
        <Label testID="files-title" size="lg" tone="strong" truncate>{segment() === "browse" ? "Files" : "Changes"}</Label>
        <Label testID="files-subtitle" size="sm" tone="muted" truncate>{[project(), machine(), branch()].filter(Boolean).join(" · ")}</Label>
      </View>
      <Menu
        testID="files-menu"
        trigger={
          <BaseButton testID="files-more" accessibilityLabel="More" class="h-10 w-10 items-center justify-center rounded-full bg-raised hover:bg-surface1">
            <Text class="font-sans text-[18px] leading-[20px] text-strong">⋯</Text>
          </BaseButton>
        }
        items={moreItems()}
        onSelect={onMore}
      />
    </View>
  );

  const mobileTasks = (
    <Scroll testID="mobile-tasks" class="flex-1" contentClass="px-4 pb-6 gap-3">
      <InsetCard testID="task-list">{taskList()}</InsetCard>
      <If when={sel() && sel()!.kind !== "file"}>
        <View testID="mobile-task-diff" class="flex-col gap-2">
          <View class="flex-row items-center gap-2">
            <Label size="lg" tone="strong" truncate class="shrink">{pane()?.title ?? ""}</Label>
            <Label size="sm" tone="muted" truncate class="flex-1">{pane()?.owner ?? ""}</Label>
          </View>
          <View class="flex-col overflow-hidden rounded-[12px] bg-surface">{diffStack(true)}</View>
        </View>
      </If>
    </Scroll>
  );

  const mobileView = (
    <View class="flex-1 flex-col">
      <If when={segment() !== "browse" || !selectedPath()}>
        {mobileHeader()}
        <View class="px-4 pt-3 pb-3">
          <Segmented testID="files-seg" label="Files view" large items={mobileSegments()} value={segment()} onChange={(id) => setSegment(id as Segm)} />
        </View>
      </If>
      <If when={segment() === "changes" || segment() === "commits"}>{mobileChanges}</If>
      <If when={segment() === "tasks"}>{mobileTasks}</If>
      <If when={segment() === "browse"}>
        <If when={!selectedPath()}>{treePane()}</If>
        <If when={selectedPath()}>{viewer()}</If>
      </If>
    </View>
  );

  return (
    <View testID="screen-files" class="flex-1 flex-col bg-background">
      <If when={!mobile()}>{desktop}</If>
      <If when={mobile()}>{mobileView}</If>
      {commitSheet()}
    </View>
  );
}

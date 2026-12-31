// Pure data helpers of the Files and Memory screens: unified-diff parsing, the
// fallback file tree (the host has no `files_list`, screens.md G5), and the
// shapes of `memory_search` / `memory_get` / `report` answers.
import type { Tone } from "../../ui";

// ---------------------------------------------------------------- file status (tokens.md §6)

export type FileStatus = "added" | "modified" | "deleted" | "renamed" | "untracked" | "conflict";

export interface FileStatusSpec {
  letter: string;
  tone: Tone;
  label: string;
}

/** Glyph + colour per file status (never colour alone). `untracked` is accent2 in tokens.md. */
export const FILE_STATUS: Record<FileStatus, FileStatusSpec> = {
  added: { letter: "A", tone: "ok", label: "added" },
  modified: { letter: "M", tone: "warn", label: "modified" },
  deleted: { letter: "D", tone: "error", label: "deleted" },
  renamed: { letter: "R", tone: "info", label: "renamed" },
  untracked: { letter: "?", tone: "accent", label: "untracked" },
  conflict: { letter: "U", tone: "error", label: "conflict" },
};

// ---------------------------------------------------------------- unified diff

export interface DiffFile {
  /** The new path (the old one for a deletion). */
  path: string;
  oldPath: string | null;
  status: FileStatus;
  added: number;
  removed: number;
  binary: boolean;
  /** This file's part of the patch, `diff --git` header included. */
  patch: string;
}

const stripPrefix = (p: string) => (p.startsWith("a/") || p.startsWith("b/") ? p.slice(2) : p);

/** Splits a `git diff` into its files. Text before the first `diff --git` is ignored. */
export function parseDiff(text: string): DiffFile[] {
  const out: DiffFile[] = [];
  let cur: DiffFile | null = null;
  let lines: string[] = [];
  let inHunk = false;
  const flush = () => {
    if (cur) {
      cur.patch = lines.join("\n") + "\n";
      out.push(cur);
    }
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flush();
      const m = /^diff --git (\S+) (\S+)$/.exec(line);
      const a = m ? stripPrefix(m[1]) : line.slice(11);
      const b = m ? stripPrefix(m[2]) : a;
      cur = { path: b, oldPath: a !== b ? a : null, status: a !== b ? "renamed" : "modified", added: 0, removed: 0, binary: false, patch: "" };
      lines = [line];
      inHunk = false;
      continue;
    }
    if (!cur) continue;
    lines.push(line);
    if (line.startsWith("@@")) {
      inHunk = true;
    } else if (!inHunk) {
      if (line.startsWith("new file mode")) cur.status = "added";
      else if (line.startsWith("deleted file mode")) {
        cur.status = "deleted";
        cur.path = cur.oldPath ?? cur.path;
      } else if (line.startsWith("rename from ")) {
        cur.oldPath = line.slice(12);
        cur.status = "renamed";
      } else if (line.startsWith("rename to ")) cur.path = line.slice(10);
      else if (line.startsWith("Binary files ")) cur.binary = true;
      else if (line.startsWith("+++ ") && line !== "+++ /dev/null") cur.path = stripPrefix(line.slice(4));
    } else if (line.startsWith("+")) cur.added++;
    else if (line.startsWith("-")) cur.removed++;
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- fallback tree (G5)

/** Where a path in the tree came from (the tree is partial until `files_list`). */
export type PathSource = "change" | "task" | "lease" | "memory" | "opened";

export interface TreeNode {
  id: string;
  label: string;
  folder: boolean;
  children: TreeNode[];
}

/** The fixed part of a glob (`src/login/**` → `src/login`, `*.md` → ""). */
export function globBase(glob: string): { path: string; isGlob: boolean } {
  const segs = glob.replace(/^\.\//, "").split("/").filter((s) => s.length > 0);
  const fixed: string[] = [];
  for (const s of segs) {
    if (/[*?[{]/.test(s)) return { path: fixed.join("/"), isGlob: true };
    fixed.push(s);
  }
  return { path: fixed.join("/"), isGlob: false };
}

export interface TreeEntryIn {
  path: string;
  /** A folder (from a glob such as `src/**`) rather than a file. */
  folder?: boolean;
}

/** Builds a tree (folders first, then by name) from known paths. Folder ids end in `/`. */
export function buildTree(entries: TreeEntryIn[]): TreeNode[] {
  const root: TreeNode = { id: "", label: "", folder: true, children: [] };
  const index = new Map<string, TreeNode>([["", root]]);
  const folderNode = (path: string): TreeNode => {
    const id = path + "/";
    const hit = index.get(id);
    if (hit) return hit;
    const slash = path.lastIndexOf("/");
    const parent = slash < 0 ? root : folderNode(path.slice(0, slash));
    const node: TreeNode = { id, label: path.slice(slash + 1), folder: true, children: [] };
    parent.children.push(node);
    index.set(id, node);
    return node;
  };
  for (const e of entries) {
    const path = e.path.replace(/^\.\//, "").replace(/\/+$/, "");
    if (!path) continue;
    if (e.folder) {
      folderNode(path);
      continue;
    }
    if (index.has(path) || index.has(path + "/")) continue;
    const slash = path.lastIndexOf("/");
    const parent = slash < 0 ? root : folderNode(path.slice(0, slash));
    const node: TreeNode = { id: path, label: path.slice(slash + 1), folder: false, children: [] };
    parent.children.push(node);
    index.set(path, node);
  }
  const sort = (n: TreeNode) => {
    n.children.sort((a, b) => (a.folder !== b.folder ? (a.folder ? -1 : 1) : a.label.localeCompare(b.label)));
    n.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

/** Every folder id of a tree (to expand it all). */
export function folderIds(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (ns: TreeNode[]) => {
    for (const n of ns) {
      if (n.folder) {
        out.push(n.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

export const isMarkdown = (path: string) => /\.(md|markdown|mdx)$/i.test(path);

// ---------------------------------------------------------------- memory

export type MemoryKind = "decision" | "gotcha" | "convention" | "module" | "fact" | "retracted";

/** tokens.md §6 memory kinds. */
export const MEMORY_KIND: Record<MemoryKind, { glyph: string; tone: Tone }> = {
  decision: { glyph: "◆", tone: "accent" },
  gotcha: { glyph: "▲", tone: "warn" },
  convention: { glyph: "≡", tone: "info" },
  module: { glyph: "■", tone: "review" },
  fact: { glyph: "●", tone: "ok" },
  retracted: { glyph: "✗", tone: "muted" },
};

export const MEMORY_KINDS = Object.keys(MEMORY_KIND) as MemoryKind[];

export interface MemoryNode {
  id: string;
  kind: string;
  title: string;
  body: string;
  about: string[];
  links: string[];
  task: string | null;
  agent: string | null;
  created: string | null;
}

export function memoryKindSpec(kind: string): { glyph: string; tone: Tone } {
  return MEMORY_KIND[kind as MemoryKind] ?? { glyph: "·", tone: "muted" };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** One node from a `memory_get` answer or a search hit (`{node: …}` wrappers too). */
export function toMemoryNode(v: unknown): MemoryNode | null {
  if (!isObj(v)) return null;
  if (isObj(v.node)) return toMemoryNode(v.node);
  const id = str(v.id);
  if (!id) return null;
  const by = isObj(v.by) ? v.by : {};
  return {
    id,
    kind: str(v.kind) ?? "fact",
    title: str(v.title) ?? id,
    body: str(v.body) ?? "",
    about: strs(v.about),
    links: strs(v.links),
    task: str(by.task) ?? str(v.task),
    agent: str(by.agent) ?? str(v.agent),
    created: str(v.created),
  };
}

/** The nodes of a `memory_search` answer: an array, or one under nodes/results/items/matches. */
export function toMemoryNodes(v: unknown): MemoryNode[] {
  let list: unknown = v;
  if (isObj(v)) list = v.nodes ?? v.results ?? v.items ?? v.matches ?? [];
  if (!Array.isArray(list)) return [];
  return list.map(toMemoryNode).filter((n): n is MemoryNode => n !== null);
}

// ---------------------------------------------------------------- report (per-task commits)

export interface TaskCommit {
  id: string;
  title: string;
  agent: string | null;
  commit: string | null;
  touched: string[];
  status: string | null;
}

/** `report` → tasks with their commit and touched files. */
export function toTaskCommits(v: unknown): TaskCommit[] {
  const list = isObj(v) && Array.isArray(v.tasks) ? v.tasks : [];
  const out: TaskCommit[] = [];
  for (const t of list) {
    if (!isObj(t)) continue;
    const id = str(t.id);
    if (!id) continue;
    out.push({
      id,
      title: str(t.title) ?? id,
      agent: str(t.agent) ?? str(t.assignee),
      commit: str(t.commit),
      touched: strs(t.touched),
      status: str(t.status),
    });
  }
  return out;
}

export const shortSha = (sha: string | null) => (sha ? sha.slice(0, 7) : "");

// ---------------------------------------------------------------- 0.48 git / files

/** git's two-letter porcelain status (`" M"`, `"A "`, `"??"`) → a file status (null when clean). */
export function porcelainStatus(xy: string | null | undefined): FileStatus | null {
  if (!xy || xy.trim() === "") return null;
  if (xy === "??") return "untracked";
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "conflict";
  if (xy.includes("R") || xy.includes("C")) return "renamed";
  if (xy.includes("D")) return "deleted";
  if (xy.includes("A")) return "added";
  return "modified";
}

/** A `git_status` / `git_diff` status word (modified, added, deleted, renamed, copied, typechange). */
export function changeStatus(word: string): FileStatus {
  switch (word) {
    case "added":
      return "added";
    case "deleted":
      return "deleted";
    case "renamed":
    case "copied":
      return "renamed";
    case "untracked":
      return "untracked";
    case "conflict":
    case "conflicted":
    case "unmerged":
      return "conflict";
    default:
      return "modified";
  }
}

export type ChangeArea = "staged" | "unstaged" | "untracked" | "conflicted";

export interface ChangeEntry {
  /** `area:path`, unique across the lists (a file can be staged and unstaged). */
  key: string;
  path: string;
  from: string | null;
  status: FileStatus;
  area: ChangeArea;
}

export interface GitStatusIn {
  staged: { path: string; status: string; from?: string | null }[];
  unstaged: { path: string; status: string; from?: string | null }[];
  untracked: string[];
  conflicted: string[];
}

/** `git_status` → rows by area, in the order the Changes list shows them. */
export function statusEntries(s: GitStatusIn): ChangeEntry[] {
  const row = (area: ChangeArea, path: string, status: FileStatus, from?: string | null): ChangeEntry => ({ key: `${area}:${path}`, path, from: from ?? null, status, area });
  return [
    ...s.conflicted.map((p) => row("conflicted", p, "conflict")),
    ...s.staged.map((c) => row("staged", c.path, changeStatus(c.status), c.from)),
    ...s.unstaged.map((c) => row("unstaged", c.path, changeStatus(c.status), c.from)),
    ...s.untracked.map((p) => row("untracked", p, "untracked")),
  ];
}

/** Uncommitted changes git would carry over or refuse on a branch switch (untracked files aside). */
export const isDirty = (s: GitStatusIn | null) => !!s && s.staged.length + s.unstaged.length + s.conflicted.length > 0;

/** The status letter per path (staged wins over untracked; conflicts win over all). */
export function statusByPath(entries: ChangeEntry[]): Map<string, FileStatus> {
  const out = new Map<string, FileStatus>();
  const rank: Record<ChangeArea, number> = { conflicted: 3, staged: 2, unstaged: 1, untracked: 0 };
  const best = new Map<string, number>();
  for (const e of entries) {
    if ((best.get(e.path) ?? -1) < rank[e.area]) {
      best.set(e.path, rank[e.area]);
      out.set(e.path, e.status);
    }
  }
  return out;
}

/** One line of a structured hunk, for the diff view (tokens.md: diff-add / diff-remove backgrounds). */
export interface DiffRow {
  kind: "add" | "remove" | "context" | "meta";
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

/** A `git_diff` hunk → numbered rows (each line keeps its prefix in `lines`). */
export function hunkRows(h: { old_start: number; new_start: number; lines: string[] }): DiffRow[] {
  let o = h.old_start;
  let n = h.new_start;
  return h.lines.map((l) => {
    const c = l.charAt(0);
    const text = l.slice(1);
    if (c === "+") return { kind: "add", oldNo: null, newNo: n++, text };
    if (c === "-") return { kind: "remove", oldNo: o++, newNo: null, text };
    if (c === "\\") return { kind: "meta", oldNo: null, newNo: null, text: l };
    return { kind: "context", oldNo: o++, newNo: n++, text };
  });
}

/** The host's machine-readable error codes (operator-mcp.md "Error codes"). */
export const ERROR_CODES = [
  "unknown_tool",
  "mode",
  "confirm_denied",
  "confirm_timeout",
  "confirm_nobody",
  "project_not_found",
  "project_ambiguous",
  "no_board",
  "out_of_scope",
  "refused",
  "bad_argument",
  "not_found",
  "rate_limited",
  "failed",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number] | "unsupported";

/** What the UI says per code (the host's own text shows under it). */
export const ERROR_LABEL: Record<ErrorCode, string> = {
  unknown_tool: "Not available on this host",
  unsupported: "Not available on this host",
  mode: "Not allowed in this device's mode",
  confirm_denied: "Denied on the host",
  confirm_timeout: "No answer on the host (timed out)",
  confirm_nobody: "Nobody on the host to confirm",
  project_not_found: "Project not found",
  project_ambiguous: "Project is ambiguous",
  no_board: "No board for this project",
  out_of_scope: "Outside this device's scope",
  refused: "Refused by the host",
  bad_argument: "Bad argument",
  not_found: "Not found",
  rate_limited: "Too many requests",
  failed: "Failed",
};

export const DIRTY_LABEL = "Uncommitted changes: commit or stash them first";

export interface ErrorInfo {
  /** The host's code (inferred when the message carries none). */
  code: ErrorCode;
  /** A refusal because the working tree has uncommitted changes (branch switch). */
  dirty: boolean;
  label: string;
  message: string;
}

const isCode = (s: string): s is (typeof ERROR_CODES)[number] => (ERROR_CODES as readonly string[]).includes(s);

/**
 * An action error → its code. Reads a `[code] …` or `code: …` prefix (after an
 * optional `tool: `), else infers it from the text: the native module passes
 * only the message today (bridge gap), so a dirty-tree refusal is recognised
 * by its wording.
 */
export function errorInfo(e: unknown): ErrorInfo {
  const raw = e instanceof Error ? e.message : String(e);
  let msg = raw;
  let code: ErrorCode | null = null;
  if (msg.startsWith("unsupported:")) code = "unsupported";
  else {
    for (let i = 0; i < 2 && !code; i++) {
      const bracket = /^\[([a-z_]+)\]\s*/.exec(msg);
      const colon = /^([a-z_]+):\s*/.exec(msg);
      if (bracket && isCode(bracket[1])) {
        code = bracket[1];
        msg = msg.slice(bracket[0].length);
      } else if (colon && isCode(colon[1])) {
        code = colon[1];
        msg = msg.slice(colon[0].length);
      } else break;
    }
  }
  // A `git_branch_switch: ` tool prefix (the SDK's "{tool}: {message}").
  const tool = /^[a-z]+_[a-z_]+:\s*/.exec(msg);
  if (tool && !isCode(tool[0].replace(/:\s*$/, ""))) msg = msg.slice(tool[0].length);
  const dirty = /uncommitted|working tree (has|is) (changes|dirty)|dirty|local changes|commit or stash/i.test(raw);
  if (dirty && (code === null || code === "failed")) code = "refused";
  if (!code) {
    if (/denied/i.test(raw)) code = "confirm_denied";
    else if (/timed? ?out/i.test(raw)) code = "confirm_timeout";
    else if (/read-only|mode/i.test(raw)) code = "mode";
    else if (/no such|not found|no branch/i.test(raw)) code = "not_found";
    else code = "failed";
  }
  const isDirtyRefusal = dirty && code === "refused";
  return { code, dirty: isDirtyRefusal, label: isDirtyRefusal ? DIRTY_LABEL : ERROR_LABEL[code], message: msg || raw };
}

// Task drawer model (design/v4-SPEC.md §3.4): pure functions the drawer and its
// tests share. The unified diff parser, the review comment batch, gate log
// highlighting, the state pill, the check strip and the activity lines.
import type { Approval, JgEvent, TaskDetail, TaskSummary, TranscriptItem } from "../../store";
import { toolVerb } from "../agent/model";

export type DrawerTab = "overview" | "conversation" | "changes" | "gate" | "activity";

export const DRAWER_TABS: readonly { id: DrawerTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "conversation", label: "Conversation" },
  { id: "changes", label: "Changes" },
  { id: "gate", label: "Gate log" },
  { id: "activity", label: "Activity" },
];

// ---------------------------------------------------------------- diff

export type DiffLineKind = "add" | "del" | "ctx" | "hunk" | "note";

export interface DiffLine {
  kind: DiffLineKind;
  /** The text without its " "/"+"/"-" prefix (the whole header for "hunk"). */
  text: string;
  /** Line number in the old file (del, ctx). */
  oldNo: number | null;
  /** Line number in the new file (add, ctx). */
  newNo: number | null;
}

export interface DiffFile {
  path: string;
  /** The old path of a rename. */
  from: string | null;
  additions: number;
  deletions: number;
  binary: boolean;
  /** `new file mode` / `deleted file mode` in the header: the whole file is added or removed. */
  status: "added" | "deleted" | "modified";
  lines: DiffLine[];
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Splits `git diff` text (the operator's `diff {task}`) into files with numbered lines. */
export function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let f: DiffFile | null = null;
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (const raw of text.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(raw);
      f = { path: m?.[2] ?? raw.slice(11), from: null, additions: 0, deletions: 0, binary: false, status: "modified", lines: [] };
      if (m && m[1] !== m[2]) f.from = m[1];
      files.push(f);
      inHunk = false;
      continue;
    }
    if (!f) continue;
    const h = HUNK.exec(raw);
    if (h) {
      oldNo = Number(h[1]);
      newNo = Number(h[2]);
      inHunk = true;
      f.lines.push({ kind: "hunk", text: raw, oldNo: null, newNo: null });
      continue;
    }
    if (!inHunk) {
      if (raw.startsWith("Binary files")) f.binary = true;
      else if (raw.startsWith("new file mode")) f.status = "added";
      else if (raw.startsWith("deleted file mode")) f.status = "deleted";
      else if (raw.startsWith("rename from ")) f.from = raw.slice(12);
      else if (raw.startsWith("+++ b/")) f.path = raw.slice(6);
      else if (raw.startsWith("+") && !raw.startsWith("+++")) {
        // A header-less snippet (no @@): number the added lines from 1.
        inHunk = true;
        newNo = 1;
        oldNo = 1;
      } else continue;
      if (!inHunk) continue;
    }
    if (raw.startsWith("+")) {
      f.lines.push({ kind: "add", text: raw.slice(1), oldNo: null, newNo: newNo++ });
      f.additions += 1;
    } else if (raw.startsWith("-")) {
      f.lines.push({ kind: "del", text: raw.slice(1), oldNo: oldNo++, newNo: null });
      f.deletions += 1;
    } else if (raw.startsWith(" ")) {
      f.lines.push({ kind: "ctx", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (raw.startsWith("\\")) {
      f.lines.push({ kind: "note", text: raw, oldNo: null, newNo: null });
    }
  }
  return files;
}

/** Project memory nodes the gate commits with the code: not "changed files" to a reader (v6 F15). */
export const isMemoryFile = (path: string): boolean => path.startsWith(".jonggrang/memory/");

/**
 * The counts the head and the Changes tab show: code files only; `memory` counts the
 * `.jonggrang/memory/` nodes apart (their lines are not in the ±).
 */
export function diffTotals(files: readonly DiffFile[]): { files: number; additions: number; deletions: number; memory: number } {
  const code = files.filter((f) => !isMemoryFile(f.path));
  return {
    files: code.length,
    additions: code.reduce((n, f) => n + f.additions, 0),
    deletions: code.reduce((n, f) => n + f.deletions, 0),
    memory: files.length - code.length,
  };
}

/** The line number a comment on `line` refers to: the new side, else the old one. */
export const lineNo = (line: DiffLine): number | null => line.newNo ?? line.oldNo;

/** A stable key of one diff line: `path:n` (new side) or `path:-n` (a removed line). */
export function lineKey(path: string, line: DiffLine): string {
  return line.newNo != null ? `${path}:${line.newNo}` : `${path}:-${line.oldNo}`;
}

// ---------------------------------------------------------------- review comments

export interface PendingComment {
  id: string;
  file: string;
  line: number;
  /** The comment is on a removed line (old numbering). */
  removed?: boolean;
  text: string;
}

/** `path:line` as the batch writes it (a removed line says so). */
export const commentRef = (c: PendingComment) => `${c.file}:${c.line}${c.removed ? " (removed line)" : ""}`;

function sorted(comments: readonly PendingComment[]): PendingComment[] {
  return [...comments].sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
}

/** Send to <assignee>: every pending comment in one prompt, with file:line references. */
export function commentsPrompt(task: string, comments: readonly PendingComment[]): string {
  const n = comments.length;
  const lines = sorted(comments).map((c) => `- ${commentRef(c)}: ${c.text.trim()}`);
  return [`Review comments on ${task} (${n} comment${n === 1 ? "" : "s"}). Address each, then run the gate again:`, ...lines].join("\n");
}

/** Reject with comments: the comments become the reason. */
export function rejectReason(comments: readonly PendingComment[]): string {
  return sorted(comments)
    .map((c) => `${commentRef(c)}: ${c.text.trim()}`)
    .join("\n");
}

// ---------------------------------------------------------------- gate log

export interface GateLine {
  text: string;
  fail: boolean;
}

const FAIL_LINE = /\b(FAIL(ED)?|fail(ed|ure|ures)?|error(\[E\d+\])?|panicked|assertion|✗|✖)\b|^\s*●\s|\bexpected\b.*\breceived\b|exit [1-9]/i;
/** The gate output split in lines, each marked when it reads as a failure ("0 failed" and PASS lines are not). */
export function gateLines(text: string): GateLine[] {
  return text
    .replace(/\n$/, "")
    .split("\n")
    .map((t) => ({ text: t, fail: FAIL_LINE.test(t) && !/\b0 failed\b/i.test(t) && !/^\s*(PASS|ok)\b/.test(t) }));
}

/**
 * What the Gate log tab says when `gate_log` has nothing (BB-14): never the raw host error.
 * A passed or pending gate has no log to keep; an older host has no `gate_log` at all.
 */
export function gateEmptyText(error: string | null | undefined, status: string | null | undefined, gatePassed?: boolean | null): string {
  const e = error ?? "";
  if (/unsupported|unknown (variant|method|tool)/i.test(e)) return "This host does not serve gate logs (jonggrang 0.49 or later does).";
  if (!e || /no gate log|not found/i.test(e)) {
    if (gatePassed || status === "done" || status === "approval") return "The gate passed. The host keeps no log for this run.";
    if (status === "review") return "The gate failed, but the host kept no log for it.";
    return "The gate has not run yet. Its output shows here after task_done.";
  }
  return `The gate log could not be read: ${e}`;
}

// ---------------------------------------------------------------- conversation slice

const isTool = (it: TranscriptItem): it is Extract<TranscriptItem, { type: "tool" }> => it.type === "tool";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The part of the assignee's session about `task` (BB-15): from the task_next that claimed it (or
 * a `▶ resume <task>` prompt) to the task_done after its last claim, inclusive. `found` false:
 * the claim is not in the scrollback (an older session), and `items` is the whole transcript.
 */
export function taskConversation(items: readonly TranscriptItem[], task: string): { items: TranscriptItem[]; found: boolean } {
  const claimRe = new RegExp(`\\bClaimed task\\s+${escapeRe(task)}(?![\\w-])`);
  const resumeRe = new RegExp(`^\\s*▶ resume ${escapeRe(task)}(?![\\w-])`);
  const verb = (it: TranscriptItem | undefined) => (it && isTool(it) ? toolVerb(it) : null);
  const claims: number[] = [];
  items.forEach((it, i) => {
    if (isTool(it) && verb(it) === "task_next" && it.output.some((l) => claimRe.test(l))) claims.push(i);
    else if (it.type === "user" && resumeRe.test(it.text)) claims.push(i);
  });
  if (!claims.length) return { items: [...items], found: false };
  const from = claims[0];
  let to = items.length - 1;
  for (let i = claims[claims.length - 1] + 1; i < items.length; i++) {
    if (verb(items[i]) !== "task_done") continue;
    to = i;
    // The assistant's wrap-up right after task_done belongs to the task too.
    while (to + 1 < items.length && items[to + 1].type !== "user" && verb(items[to + 1]) !== "task_next") to++;
    break;
  }
  return { items: items.slice(from, to + 1), found: true };
}

// ---------------------------------------------------------------- state pill

export type DrawerPillTone = "amber" | "red" | "blue" | "violet" | "green" | "neutral";

export interface DrawerState {
  /** Board column: Queued · Doing · Review · Blocked · Done (or Failed, Cancelled). */
  label: string;
  tone: DrawerPillTone;
  /** The task is in approval: the review footer shows. */
  review: boolean;
  /** The gate failed (task in review after a failed gate): R retries. */
  failed: boolean;
}

/** The lanes of `approval` not yet approved. */
export const openLanes = (a: Approval | null | undefined): string[] => (a?.lanes ?? []).filter((l) => !l.approved).map((l) => l.lane);

/**
 * Whether the user can approve `status` (v6 F15), as the board rules it: only a task in
 * `approval` (a reviewer lane waits) takes an approve. A task that went straight to done had no
 * lane on the team: its commit is made, there is nothing to approve, and `note` says so.
 */
export function approveRule(status: string | null | undefined): { canApprove: boolean; note: string | null } {
  if (status === "approval") return { canApprove: true, note: null };
  if (status === "done") return { canApprove: false, note: "Done without review: the team has no reviewer lane, so the gate's commit is final. Comments go to the assignee." };
  return { canApprove: false, note: null };
}

/** The drawer's state pill: `Review · code lane` in approval, else the column. */
export function drawerState(task: Pick<TaskSummary, "status"> | null, approval?: Approval | null): DrawerState {
  const s = task?.status ?? "queued";
  switch (s) {
    case "approval": {
      const lanes = openLanes(approval);
      const label = lanes.length ? `Review · ${lanes.join(", ")} lane${lanes.length > 1 ? "s" : ""}` : "Review";
      return { label, tone: "amber", review: true, failed: false };
    }
    case "review":
      return { label: "Gate failed", tone: "red", review: false, failed: true };
    case "blocked":
    case "waiting":
      return { label: "Blocked", tone: "violet", review: false, failed: false };
    case "claimed":
    case "running":
      return { label: "Doing", tone: "blue", review: false, failed: false };
    case "done":
      return { label: "Done", tone: "green", review: false, failed: false };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral", review: false, failed: false };
    default:
      return { label: "Queued", tone: "neutral", review: false, failed: false };
  }
}

// ---------------------------------------------------------------- check strip

export type CheckState = "done" | "active" | "failed" | "todo";

export interface Check {
  id: "leases" | "gate" | "review" | "commit";
  label: string;
  state: CheckState;
}

/** Leases › Gate › Review › Commit, from the task status. */
export function checkStrip(status: string | null | undefined): Check[] {
  const s = status ?? "queued";
  const st = (leases: CheckState, gate: CheckState, review: CheckState, commit: CheckState): Check[] => [
    { id: "leases", label: "Leases", state: leases },
    { id: "gate", label: "Gate", state: gate },
    { id: "review", label: "Review", state: review },
    { id: "commit", label: "Commit", state: commit },
  ];
  switch (s) {
    case "claimed":
    case "running":
    case "waiting":
    case "blocked":
      return st("done", "todo", "todo", "todo");
    case "review":
      return st("done", "failed", "todo", "todo");
    // A passed gate commits, then waits for the reviewer lanes.
    case "approval":
      return st("done", "done", "active", "done");
    case "done":
      return st("done", "done", "done", "done");
    default:
      return st("todo", "todo", "todo", "todo");
  }
}

// ---------------------------------------------------------------- overview / activity

/** The leases to show: the board's leases of the task, else its declared paths. */
export function leaseRows(task: TaskDetail | null, leases: readonly { glob: string; holder?: string | null; task?: string | null }[]): { glob: string; holder: string | null }[] {
  const held = leases.filter((l) => l.task === task?.id).map((l) => ({ glob: l.glob, holder: l.holder ?? null }));
  if (held.length) return held;
  return (task?.paths ?? []).map((glob) => ({ glob, holder: null }));
}

export interface MemoryNote {
  id: string | null;
  kind: string | null;
  title: string;
  body: string;
}

/** `memory_search` answers an array of nodes (or `{ results: [...] }`); anything else is none. */
export function memoryNotes(raw: unknown): MemoryNote[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { results?: unknown }).results) ? (raw as { results: unknown[] }).results : [];
  const out: MemoryNote[] = [];
  for (const n of list) {
    if (!n || typeof n !== "object") continue;
    // `jonggrang memory search --json` wraps each hit: [{ node: { id, kind, title, body, … }, … }].
    const wrapped = (n as { node?: unknown }).node;
    const o = (wrapped && typeof wrapped === "object" ? wrapped : n) as Record<string, unknown>;
    if (typeof o.title !== "string") continue;
    out.push({
      id: typeof o.id === "string" ? o.id : null,
      kind: typeof o.kind === "string" ? o.kind : null,
      title: o.title,
      body: typeof o.body === "string" ? o.body : "",
    });
  }
  return out;
}

export interface ActivityLine {
  at: number;
  text: string;
  family: string;
}

/** The ledger events about `task` as timeline lines ("review approved · reviewer"). */
export function activityLines(task: string, batches: readonly { at: number; events: readonly JgEvent[] }[]): ActivityLine[] {
  const out: ActivityLine[] = [];
  for (const b of batches) {
    for (const e of b.events) {
      if (e.type !== "ledger" || e.task !== task) continue;
      const who = e.agent ? ` · ${e.agent}` : "";
      out.push({ at: e.at ? Date.parse(e.at) || b.at : b.at, text: `${e.family} ${e.action}${who}`, family: e.family });
    }
  }
  return out;
}

/**
 * The task's history the host keeps (BB-16), for a task that moved before the app connected (or
 * before a reconnect): its claim, its last gate and its commit, from task_get / team_status /
 * events_history. Lines at or after `before` (the first live event) are left out: the live
 * events tell those.
 */
export function historyLines(
  meta: { claimedAt: number | null; claimedBy: string | null; doneAt: number | null; commit: string | null },
  gate: { passed: boolean; at?: number | null; summary?: string | null } | null | undefined,
  before: number | null = null,
): ActivityLine[] {
  const out: ActivityLine[] = [];
  if (meta.claimedAt != null) out.push({ at: meta.claimedAt, text: `task claimed${meta.claimedBy ? ` · ${meta.claimedBy}` : ""}`, family: "task" });
  const gateAt = gate?.at != null ? gate.at * 1000 : null;
  if (gate && gateAt != null) out.push({ at: gateAt, text: `gate ${gate.passed ? "passed" : "failed"}${gate.summary ? ` · ${gate.summary}` : ""}`, family: "gate" });
  const commit = shortCommit(meta.commit);
  const doneAt = meta.doneAt ?? (gate?.passed ? gateAt : null);
  if (commit && doneAt != null) out.push({ at: doneAt + (doneAt === gateAt ? 1 : 0), text: `committed ${commit}`, family: "commit" });
  return out.filter((l) => before == null || l.at < before).sort((a, b) => a.at - b.at);
}

/** 24h clock time of `ms` ("13:40"). */
export function clock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A short commit hash from review_list's `commit` (a hash, or the commit subject when the host gives one). */
export function shortCommit(commit: string | null | undefined): string | null {
  if (!commit) return null;
  return /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : commit;
}

/**
 * Who added `task`: the host's `created_by` / `added_by` when it sends one, else the team's lead
 * (only the lead adds tasks in jonggrang; a task the user typed in the app goes through the lead
 * too), else "lead". Never the assignee: the worker only wrote it.
 */
export function taskAuthor(task: Record<string, unknown> | null, agents: readonly { name: string; role?: string | null }[]): string {
  for (const k of ["created_by", "added_by", "author"]) {
    const v = task?.[k];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return agents.find((a) => a.role === "lead")?.name ?? "lead";
}

/** The drawer's people line head: "added by lead · worker-1 wrote it". */
export function authorLine(author: string, assignee: string | null): string[] {
  const out = [`added by ${author}`];
  if (assignee) out.push(`${assignee} wrote it`);
  return out;
}

/**
 * What the drawer's Note shows (v6 F14): the latest checkpoint note (`task_note`, which task_get
 * carries as `checkpoint {text, by}`), else the task's status note (block reason, gate tail,
 * handoff note). A done or approval task's `note` is only its commit hash, which the head
 * already shows: no Note then. Null: nothing to show.
 */
export function taskNote(detail: (TaskDetail & { checkpoint?: unknown }) | null | undefined): { text: string; by: string | null } | null {
  if (!detail) return null;
  const cp = detail.checkpoint as { text?: unknown; by?: unknown } | null | undefined;
  if (cp && typeof cp.text === "string" && cp.text.trim()) return { text: cp.text.trim(), by: typeof cp.by === "string" && cp.by ? cp.by : null };
  const note = (detail.note ?? "").trim();
  if (!note) return null;
  if (/^[0-9a-f]{7,40}$/i.test(note)) return null;
  return { text: note, by: null };
}

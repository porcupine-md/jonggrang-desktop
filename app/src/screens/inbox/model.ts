// Inbox data: store signals → bucketed rows (docs/design/README.md §5.1, §6.1).
// Pure helpers plus the per-store app-side state the Inbox keeps (pins,
// manual unread marks, when a status change was seen). Nothing here is faked:
// an age shows only for a change the app saw; the host sends no timestamps.
import { signal, type Signal } from "nsh";
import type { Agent, Pane, Store, TaskSummary } from "../../store";
import { resolveAgentStatus, type AgentStatus } from "../../ui";

/** Inbox buckets, in display order. Pinned rows sit above all of them. */
export type Bucket = "pinned" | "needs" | "approval" | "working" | "done" | "idle";

export const BUCKET_ORDER: Bucket[] = ["pinned", "needs", "approval", "working", "done", "idle"];

export const BUCKET_LABEL: Record<Bucket, string> = {
  pinned: "PINNED",
  needs: "NEEDS YOU",
  approval: "AWAITING APPROVAL",
  working: "WORKING",
  done: "DONE",
  idle: "IDLE",
};

export const isNeedsYou = (s: AgentStatus) => s === "blocked" || s === "needs-you" || s === "error";

export function bucketOf(s: AgentStatus): Exclude<Bucket, "pinned" | "approval"> {
  if (isNeedsYou(s)) return "needs";
  if (s === "working") return "working";
  if (s === "done") return "done";
  return "idle";
}

/** One Inbox row: an agent, or a task awaiting approval. */
export interface InboxRow {
  key: string;
  kind: "agent" | "task";
  bucket: Bucket;
  /** Agent name, or task id. */
  name: string;
  status: AgentStatus;
  project: string | null;
  machine: string | null;
  pane: Pane | null;
  agent: Agent | null;
  /** The agent's task in approval (Approve action), or the row's task. */
  approvalTask: TaskSummary | null;
  /** Line 2: blocked reason / last output line / task title. */
  detail: string;
  unread: boolean;
  /** ms epoch of the last status change the app saw, or null. */
  since: number | null;
  contextUsed: number | null;
}

/** App-side Inbox state for one store. */
export interface InboxState {
  pinned: Signal<string[]>;
  /** Agent names marked unread by hand (the store's unread set is by pane). */
  forcedUnread: Signal<string[]>;
  /** Agent name → [status, ms of the change]. */
  seen: Signal<Record<string, [AgentStatus, number]>>;
  /** The same map, updated at once (the signal follows a microtask later). */
  seenNow: Record<string, [AgentStatus, number]>;
}

const states = new WeakMap<Store, InboxState>();

export function inboxState(store: Store): InboxState {
  let s = states.get(store);
  if (!s) {
    s = { pinned: signal<string[]>([]), forcedUnread: signal<string[]>([]), seen: signal<Record<string, [AgentStatus, number]>>({}), seenNow: {} };
    states.set(store, s);
  }
  return s;
}

/** The last non-empty line of a pane's text. */
export function lastLine(text: string | undefined): string {
  if (!text) return "";
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (l) return l;
  }
  return "";
}

/** Harness chrome, not something the agent said: Claude Code / codex / pi status
 * bars, input-box borders, the empty prompt, spinners and update notices. */
const CHROME_RES: RegExp[] = [
  /^[\s─━│┃╭╮╰╯┌┐└┘├┤┬┴┼═║╔╗╚╝▔▁\-|+]*$/, // box borders, rules
  /^[│┃|]\s*[>❯›]?\s*[│┃|]?$/, // empty input box row
  /^[>❯›]\s*$/, // empty prompt
  /^[>❯›]\s+(Try ".*"|Ask .*|Type .*)$/, // prompt placeholder
  /⏵⏵|⏸/, // Claude Code mode line
  /bypass permissions|accept edits|auto-accept|plan mode|shift\+tab to cycle|\? for shortcuts/i,
  /auto-update failed|update available|new version available/i,
  /esc to (interrupt|cancel)|ctrl\+c to (interrupt|stop)/i, // spinners: "✻ Thinking… (esc to interrupt)"
  /^[✻✽✢✳✶✷✸✹✺·*⠁-⣿◐◓◑◒]\s+\S+(…|\.\.\.)/, // spinner without a hint
  /context left until auto-compact|tokens? (used|left)|^\d+% context left/i,
];

/** True for a line that is harness chrome (see CHROME_RES), not output. */
export function isChromeLine(line: string): boolean {
  const l = line.trim();
  return !l || CHROME_RES.some((re) => re.test(l));
}

/** Strip a leading box border so "│ ● text │" reads as "● text". */
const unbox = (l: string) => l.replace(/^[│┃]\s?/, "").replace(/\s?[│┃]$/, "").trim();

/** Assistant line: Claude Code "●", codex "•", pi "◆" bullets. */
const ASSISTANT_RE = /^[●•◆⏺]\s+/;
/** Lines from the bottom searched for an assistant line or question. */
const PREVIEW_LOOKBACK = 60;
const isQuestion = (l: string) => /\?\s*$|\(y\/n\)\s*\??$/i.test(l);

/** The Inbox preview: the last thing the agent said (an assistant line or a
 * question), skipping harness chrome; else the last non-chrome line. */
export function previewLine(text: string | undefined): string {
  if (!text) return "";
  const lines = text.split("\n");
  let fallback = "";
  // Look back over the latest screenful only: an old bullet far up is stale.
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - PREVIEW_LOOKBACK); i--) {
    if (isChromeLine(lines[i])) continue;
    const l = unbox(lines[i]);
    if (!l || isChromeLine(l)) continue;
    if (ASSISTANT_RE.test(l)) return l.replace(ASSISTANT_RE, "");
    if (isQuestion(l)) return l;
    if (!fallback) fallback = l;
  }
  return fallback;
}

/** The project name the board belongs to (the connection's, else the board's path). */
export function projectName(store: Store): string | null {
  const explicit = store.currentProject() ?? store.conn().project;
  if (explicit) return explicit;
  const path = store.board()?.project;
  return store.projects().find((p) => p.path === path || p.name === path)?.name ?? path ?? null;
}

/** The pane that shows `agent`, if any. */
export function paneOf(store: Store, agent: string): Pane | null {
  return store.panes().find((p) => p.agent?.name === agent) ?? null;
}

export function isUnread(store: Store, name: string, pane: Pane | null): boolean {
  if (inboxState(store).forcedUnread().includes(name)) return true;
  return pane ? store.unread().includes(pane.id) : false;
}

/** Every row, sorted by bucket, then most recent change, then name. */
export function inboxRows(store: Store): InboxRow[] {
  const st = inboxState(store);
  const pinned = st.pinned();
  const seen = st.seen();
  const project = projectName(store);
  const machine = store.conn().machine ?? null;
  const tasks = store.tasks();
  const reviews = store.reviews();
  const texts = store.paneText();
  const rows: InboxRow[] = [];

  for (const a of store.agents()) {
    const pane = paneOf(store, a.name);
    const status = resolveAgentStatus(pane?.agent?.status, a.status);
    const approvalTask = reviews.find((t) => t.assignee === a.name) ?? null;
    const task = tasks.find((t) => t.assignee === a.name && t.status !== "done" && t.status !== "cancelled");
    const out = previewLine(pane ? texts[pane.id] : undefined);
    const detail = isNeedsYou(status) ? out || STATUS_WORD[status] : out || (task ? `${task.id}: ${task.title}` : "");
    rows.push({
      key: `agent:${a.name}`,
      kind: "agent",
      bucket: pinned.includes(a.name) ? "pinned" : bucketOf(status),
      name: a.name,
      status,
      project,
      machine,
      pane,
      agent: a,
      approvalTask,
      detail,
      unread: isUnread(store, a.name, pane),
      since: seen[a.name]?.[0] === status ? seen[a.name][1] || null : null,
      contextUsed: typeof a.context_used === "number" ? a.context_used : null,
    });
  }
  for (const t of reviews) {
    rows.push({
      key: `task:${t.id}`,
      kind: "task",
      bucket: "approval",
      name: t.id,
      status: "unknown",
      project,
      machine,
      pane: null,
      agent: null,
      approvalTask: t,
      detail: t.assignee ? `${t.assignee} · ready for review` : "ready for review",
      unread: false,
      since: null,
      contextUsed: null,
    });
  }
  const rank = (b: Bucket) => BUCKET_ORDER.indexOf(b);
  return rows.sort(
    (x, y) => rank(x.bucket) - rank(y.bucket) || (y.since ?? 0) - (x.since ?? 0) || x.name.localeCompare(y.name),
  );
}

const STATUS_WORD: Record<AgentStatus, string> = {
  blocked: "blocked",
  "needs-you": "needs you",
  error: "failed",
  working: "working",
  done: "done",
  idle: "idle",
  unknown: "",
};

/** Rows grouped by bucket, empty buckets left out. */
export function groupRows(rows: InboxRow[]): { bucket: Bucket; rows: InboxRow[] }[] {
  return BUCKET_ORDER.map((bucket) => ({ bucket, rows: rows.filter((r) => r.bucket === bucket) })).filter(
    (g) => g.rows.length > 0,
  );
}

/** Counts for badges: needs you, done (unread), working, awaiting approval. */
export function inboxCounts(store: Store): { needs: number; done: number; working: number; approval: number } {
  const rows = inboxRows(store).filter((r) => r.kind === "agent");
  return {
    needs: rows.filter((r) => isNeedsYou(r.status)).length,
    done: rows.filter((r) => r.status === "done" && r.unread).length,
    working: rows.filter((r) => r.status === "working").length,
    approval: store.reviews().length,
  };
}

/** Records status changes; returns the agents that just became needs-you or done. */
export function observeStatuses(store: Store, now = Date.now()): { name: string; status: AgentStatus }[] {
  const st = inboxState(store);
  const prev = st.seenNow;
  const first = Object.keys(prev).length === 0;
  const next: Record<string, [AgentStatus, number]> = {};
  const changed: { name: string; status: AgentStatus }[] = [];
  let dirty = false;
  for (const a of store.agents()) {
    const pane = paneOf(store, a.name);
    const status = resolveAgentStatus(pane?.agent?.status, a.status);
    const old = prev[a.name];
    if (old && old[0] === status) {
      next[a.name] = old;
      continue;
    }
    dirty = true;
    // The first snapshot is not a change: no age, no toast.
    next[a.name] = [status, first || !old ? 0 : now];
    if (!first && old && (isNeedsYou(status) || status === "done")) changed.push({ name: a.name, status });
  }
  if (dirty || Object.keys(prev).length !== Object.keys(next).length) {
    st.seenNow = next;
    // Written outside the effect that observes, so the graph does not re-run from inside a run.
    queueMicrotask(() => st.seen.set(st.seenNow));
  }
  return changed;
}

/** `2m`, `now`, `3h`. */
export function ageLabel(since: number | null, now = Date.now()): string {
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 30) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

// ---------------------------------------------------------------- actions

export function markRead(store: Store, row: InboxRow): void {
  const st = inboxState(store);
  st.forcedUnread.set(st.forcedUnread().filter((n) => n !== row.name));
  if (row.pane) store.markSeen(row.pane.id);
}

export function markUnread(store: Store, row: InboxRow): void {
  const st = inboxState(store);
  if (!st.forcedUnread().includes(row.name)) st.forcedUnread.set([...st.forcedUnread(), row.name]);
}

export function toggleRead(store: Store, row: InboxRow): void {
  if (row.unread) markRead(store, row);
  else markUnread(store, row);
}

export function togglePin(store: Store, row: InboxRow): void {
  const st = inboxState(store);
  const p = st.pinned();
  st.pinned.set(p.includes(row.name) ? p.filter((n) => n !== row.name) : [...p, row.name]);
}

export function markAllRead(store: Store): void {
  const st = inboxState(store);
  st.forcedUnread.set([]);
  for (const id of store.unread()) store.markSeen(id);
}

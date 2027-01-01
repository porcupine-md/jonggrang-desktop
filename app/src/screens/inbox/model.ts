// Inbox data: store signals → bucketed rows (docs/design/README.md §5.1, §6.1).
// Pure helpers plus the per-store app-side state the Inbox keeps (pins,
// manual unread marks, when a status change was seen). Nothing here is faked:
// an age shows only for a change the app saw; the host sends no timestamps.
import { signal, type Signal } from "nsh";
import type { Agent, HostConfirm, JgEvent, Pane, Store, TaskSummary } from "../../store";

export type { HostConfirm };
import { resolveAgentStatus, type AgentStatus } from "../../ui";
import { watchAutoAllow } from "./autoAllow";

/** Tokens and cost an agent used (`AgentSummary.usage`, 0.48). */
export interface AgentUsage {
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  tokens?: number;
  /** US dollars; absent when the harness gives no cost. */
  cost_usd?: number | null;
}

/** team_status agent as the 0.48 SDK types it (`AgentSummary`): the store's
 * `Agent` plus the fields it passes through untyped. */
export interface AgentSummary extends Agent {
  pane?: string | null;
  harness?: string | null;
  model?: string | null;
  effort?: string | null;
  profile?: string | null;
  focus?: string | null;
  /** Its current (claimed, running or waiting) task id. */
  task?: string | null;
  last_seen?: number | null;
  usage?: AgentUsage | null;
}

const optStr = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const optNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Reads the typed fields off a team_status agent (untyped extras checked, never trusted). */
export function agentSummary(a: Agent): AgentSummary {
  const u = a.usage;
  let usage: AgentUsage | null = null;
  if (u && typeof u === "object") {
    const r = u as Record<string, unknown>;
    const tokens = optNum(r.tokens) ?? [r.input, r.output, r.cache_read, r.cache_write].reduce<number>((n, v) => n + (optNum(v) ?? 0), 0);
    usage = { input: optNum(r.input) ?? undefined, output: optNum(r.output) ?? undefined, cache_read: optNum(r.cache_read) ?? undefined, cache_write: optNum(r.cache_write) ?? undefined, tokens, cost_usd: optNum(r.cost_usd) };
  }
  return {
    ...a,
    pane: optStr(a.pane),
    harness: optStr(a.harness) ?? a.kind ?? null,
    model: optStr(a.model),
    effort: optStr(a.effort),
    task: optStr(a.task),
    last_seen: optNum(a.last_seen),
    usage,
  };
}

/** `182k tok · $1.20`; "" without usage. */
export function usageLabel(u: AgentUsage | null | undefined): string {
  if (!u || !u.tokens) return "";
  const t = u.tokens;
  const tok = t >= 1_000_000 ? `${(t / 1_000_000).toFixed(1)}M` : t >= 1000 ? `${Math.round(t / 1000)}k` : `${t}`;
  return typeof u.cost_usd === "number" ? `${tok} tok · $${u.cost_usd.toFixed(2)}` : `${tok} tok`;
}

/** `claude-sonnet-5-5` → `sonnet-5-5` (the harness pill says claude). */
const shortModel = (m: string) => m.replace(/^claude-/, "");

/** Inbox buckets (v3 grouped cards), in display order. Pinned rows sit above all of them;
 * a task awaiting approval is a Done row ("gate passed, waiting for approval"). */
export type Bucket = "pinned" | "needs" | "failed" | "done" | "working" | "idle";

export const BUCKET_ORDER: Bucket[] = ["pinned", "needs", "failed", "done", "working", "idle"];

export const BUCKET_LABEL: Record<Bucket, string> = {
  pinned: "Pinned",
  needs: "Needs you",
  failed: "Failed",
  done: "Done",
  working: "Working",
  idle: "Idle",
};

export const isNeedsYou = (s: AgentStatus) => s === "blocked" || s === "needs-you" || s === "error";

export function bucketOf(s: AgentStatus): Exclude<Bucket, "pinned"> {
  if (s === "error") return "failed";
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
  agent: AgentSummary | null;
  /** The agent's harness (claude, pi, codex …), null for a task row. */
  harness: string | null;
  /** Line 1 extras: model and usage (`sonnet-5-5 · 182k tok · $1.20`). */
  meta: string;
  /** The agent's task in approval (Approve action), or the row's task. */
  approvalTask: TaskSummary | null;
  /** Line 2: blocked reason / last output line / task title. */
  detail: string;
  /** Line 1 after the project: the task title (or the agent name without a task). */
  title: string;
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
  /** The host's notify toasts since connect, newest first (host.notify). */
  notices: Signal<HostNotice[]>;
}

/** A host notify toast (`host.notify`); `seen` from `host.seen` with notifications. */
export interface HostNotice {
  key: string;
  title: string;
  body: string | null;
  client: string | null;
  at: number;
  seen: boolean;
}

/** Most notices kept. */
export const NOTICE_MAX = 20;

/** Applies host notify / seen events to the Inbox state (pure over the signals; tests
 * call it). Confirms live in the store (`store.confirms`): it seeds them on connect. */
export function applyHostEvents(st: InboxState, events: JgEvent[], receivedAt = Date.now()): void {
  let notices = st.notices();
  const before = notices;
  for (const e of events) {
    if (e.type !== "host") continue;
    const raw = e.raw ?? {};
    const at = optNum(raw.at_ms) ?? receivedAt;
    if (e.what === "notify") {
      const n: HostNotice = { key: `${at}:${notices.length}:${optStr(raw.title) ?? ""}`, title: optStr(raw.title) ?? "Notification", body: optStr(raw.body), client: optStr(raw.client), at, seen: false };
      notices = [n, ...notices].slice(0, NOTICE_MAX);
    } else if (e.what === "seen" && raw.notifications === true) {
      notices = notices.map((n) => (n.at <= at && !n.seen ? { ...n, seen: true } : n));
    }
  }
  if (notices !== before) st.notices.set(notices);
}

const states = new WeakMap<Store, InboxState>();

export function inboxState(store: Store): InboxState {
  let s = states.get(store);
  if (!s) {
    s = {
      pinned: signal<string[]>([]),
      forcedUnread: signal<string[]>([]),
      seen: signal<Record<string, [AgentStatus, number]>>({}),
      seenNow: {},
      notices: signal<HostNotice[]>([]),
    };
    states.set(store, s);
    const st = s;
    // Follow host.* for the store's life. replay: a notify the store got before the
    // Inbox first mounted shows at once.
    store.onEvents((events, at) => applyHostEvents(st, events, at), { replay: true });
    // v6 F7: "Always allow jonggrang tools for this team" answers from here, whatever screen shows.
    watchAutoAllow(store);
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

/** The pane that shows `agent`, if any: the one team_status names (0.48 `pane`), else by agent name. */
export function paneOf(store: Store, agent: string | Agent): Pane | null {
  const panes = store.panes();
  if (typeof agent !== "string") {
    const id = optStr(agent.pane);
    const byId = id ? panes.find((p) => p.id === id) : undefined;
    if (byId) return byId;
    agent = agent.name;
  }
  const name = agent;
  return panes.find((p) => p.agent?.name === name) ?? null;
}

/** Forced by hand, else the pane is unseen: the host's flag (0.48 `unseen`,
 * cleared by mark_seen) or the app-side unread set (store.unseenPanes has both). */
export function isUnread(store: Store, name: string, pane: Pane | null): boolean {
  if (inboxState(store).forcedUnread().includes(name)) return true;
  return pane ? store.unseenPanes().includes(pane.id) : false;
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

  for (const raw of store.agents()) {
    const a = agentSummary(raw);
    const pane = paneOf(store, a);
    const status = resolveAgentStatus(pane, a.status);
    const approvalTask = reviews.find((t) => t.assignee === a.name) ?? null;
    // The host names the agent's current task (0.48); older hosts: guess by assignee.
    const task = a.task
      ? (tasks.find((t) => t.id === a.task) ?? { id: a.task, title: "" })
      : tasks.find((t) => t.assignee === a.name && t.status !== "done" && t.status !== "cancelled");
    const taskLabel = task ? (task.title ? `${task.id}: ${task.title}` : task.id) : "";
    const out = previewLine(pane ? texts[pane.id] : undefined);
    const confirm = pane ? store.confirms().find((c) => c.pane === pane.id) : undefined;
    const detail = confirm
      ? `waiting for confirm on host: ${confirm.tool}${confirm.why ? ` (${confirm.why})` : ""}`
      : isNeedsYou(status)
        ? out || STATUS_WORD[status]
        : out || taskLabel;
    const meta = [a.model ? shortModel(a.model) : "", usageLabel(a.usage)].filter(Boolean).join(" · ");
    rows.push({
      key: `agent:${a.name}`,
      kind: "agent",
      // A confirm waiting on the host for this agent's pane needs the user too.
      bucket: pinned.includes(a.name) ? "pinned" : confirm ? "needs" : bucketOf(status),
      name: a.name,
      status,
      project,
      machine,
      pane,
      agent: a,
      harness: a.harness ?? null,
      meta,
      approvalTask,
      detail,
      title: task ? task.title || task.id : a.name,
      unread: isUnread(store, a.name, pane),
      // The status change this client saw, else the host's last_seen (so every row has an age).
      since: (seen[a.name]?.[0] === status ? seen[a.name][1] || null : null) ?? epochMs(a.last_seen),
      contextUsed: typeof a.context_used === "number" ? a.context_used : null,
    });
  }
  for (const t of reviews) {
    const assignee = rows.find((r) => r.kind === "agent" && r.name === t.assignee);
    rows.push({
      key: `task:${t.id}`,
      kind: "task",
      bucket: "done",
      name: t.id,
      status: "unknown",
      project,
      machine,
      pane: null,
      agent: null,
      harness: null,
      meta: "",
      approvalTask: t,
      detail: "gate passed, waiting for approval",
      title: t.title || t.id,
      unread: false,
      // The task carries no timestamp: its assignee's age (the gate passed when it went quiet).
      since: epochMs(t.updated_at) ?? assignee?.since ?? null,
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
    needs: rows.filter((r) => isNeedsYou(r.status) || r.bucket === "needs").length,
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
    const pane = paneOf(store, a);
    const status = resolveAgentStatus(pane, a.status);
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

/** A host timestamp → epoch ms: Unix seconds (team_status `last_seen`), ms passes through; null when absent. */
export function epochMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v < 1e12 ? v * 1000 : v;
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
  for (const id of store.unseenPanes()) store.markSeen(id);
}

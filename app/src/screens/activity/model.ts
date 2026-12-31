// Activity feed model (docs/design/README.md §5.2, screens.md §2 "Activity view").
//
// The feed is what the app saw since it connected (agent status changes,
// task.*, review.*, lease.*, agent.*; 0.48: pane.program_status_changed,
// pane.process / title / cwd / output, host.notify / confirm_*, ci.* and
// notify.*) plus `report` task history (⛔ G8: no
// history call for candi events). One feed per store, kept for the app's
// life, so leaving and re-opening the view keeps its items.
//
// Source of live events: the store's own event loop, through
// `store.onEvents` (called before the store applies a batch, so agents are
// named from the panes as they were). The shell creates the feed at start
// (`activityFeed(store)`), so it covers everything since connect; a feed
// created later still replays the store's ring buffer of recent batches.
// `unseen` counts live items that arrived since the view last showed them:
// the sidebar's Activity unread dot.
//
// Grouping: noisy pane events (pane.output at up to 4/s, title churn from
// harness spinners, cwd) carry a `group` key; a new one within COALESCE_MS of
// the last item of the same group replaces it and bumps its count ("×12")
// instead of adding a row, and never counts toward `unseen`.

import { signal } from "nsh";
import type { JgEvent, Store } from "../../store";
import { agentStatus, BOARD_STATUS, TASK_STATUS, type AgentStatus, type TaskStatus, type Tone } from "../../ui";

/** The feed's filter kinds (the header chips). */
export type FeedKind = "agent" | "task" | "review" | "lease" | "pane" | "ci" | "notify";

export const FEED_KINDS: { id: FeedKind; label: string }[] = [
  { id: "agent", label: "Agents" },
  { id: "task", label: "Tasks" },
  { id: "review", label: "Reviews" },
  { id: "lease", label: "Leases" },
  { id: "pane", label: "Panes" },
  { id: "ci", label: "CI" },
  { id: "notify", label: "Notify" },
];

/** Kinds shown when the view opens: pane noise (output, titles) is opt-in. */
export const DEFAULT_KINDS: FeedKind[] = ["agent", "task", "review", "lease", "ci", "notify"];

/** A grouped event within this long of its group's last item merges into it. */
export const COALESCE_MS = 60_000;

/** One row of the feed. */
export interface FeedItem {
  id: string;
  /** Epoch ms. */
  at: number;
  kind: FeedKind;
  glyph: string;
  tone: Tone;
  text: string;
  agent: string | null;
  project: string | null;
  task: string | null;
  pane: string | null;
  /** live: seen since connect; report: from `report` history. */
  source: "live" | "report";
  /** Coalescing key (noisy pane events); null: never merged. */
  group?: string | null;
  /** Events merged into this row (1 when alone). */
  count?: number;
}

/** Most items kept (oldest dropped). */
export const FEED_MAX = 500;

// ---------------------------------------------------------------- helpers

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** A project path or name → its name (ledger events may carry the path). */
export function projectName(p: string | null | undefined): string | null {
  if (!p) return null;
  const parts = p.split("/").filter((x) => x.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : p;
}

/** An ISO time (or epoch s / ms) → epoch ms; null when unreadable. */
export function parseTime(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string" && v.length > 0) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

const AGENT_PHRASE: Record<AgentStatus, string> = {
  working: "is working",
  blocked: "needs you",
  "needs-you": "needs you",
  done: "finished",
  error: "failed",
  idle: "is idle",
  unknown: "changed status",
};

/** Task ledger action → the task status it means (for glyph and phrase). */
const TASK_ACTION: Record<string, TaskStatus> = {
  added: "queued",
  created: "queued",
  queued: "queued",
  retried: "queued",
  claimed: "claimed",
  started: "running",
  running: "running",
  waiting: "waiting",
  resumed: "running",
  approval: "approval",
  review: "review",
  gate_failed: "review",
  failed: "review",
  blocked: "blocked",
  done: "done",
  completed: "done",
  cancelled: "cancelled",
};

const TASK_PHRASE: Partial<Record<TaskStatus, string>> = {
  queued: "queued",
  claimed: "claimed",
  running: "running",
  waiting: "waiting",
  approval: "awaiting approval",
  review: "gate failed",
  blocked: "blocked",
  done: "done",
  cancelled: "cancelled",
};

/** What the feed needs to name things: the store's current snapshots. */
export interface FeedContext {
  paneAgent(pane: string): { name: string; project: string | null } | null;
  task(id: string): { title: string; assignee: string | null } | null;
  project(): string | null;
}

export function storeContext(store: Store): FeedContext {
  return {
    paneAgent(pane) {
      const p = store.panes().find((x) => x.id === pane);
      const name = p?.agent?.name ?? null;
      return name ? { name, project: p?.agent?.project ?? p?.project ?? null } : null;
    },
    task(id) {
      const t = store.tasks().find((x) => x.id === id);
      return t ? { title: t.title, assignee: t.assignee ?? null } : null;
    },
    project: () => store.currentProject() ?? store.conn().project ?? null,
  };
}

let nextId = 0;
const newId = (prefix: string) => `${prefix}${++nextId}`;

/** An `at_ms` field: epoch ms as given (parseTime would read a small number as seconds). */
const msTime = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : parseTime(v));

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The pane's agent name, else `pane <id>`. */
function paneWho(ctx: FeedContext, pane: string): { label: string; agent: string | null; project: string | null } {
  const who = ctx.paneAgent(pane);
  return who ? { label: who.name, agent: who.name, project: who.project } : { label: `pane ${pane}`, agent: null, project: null };
}

const PROGRAM_SOURCE: Record<string, string> = { osc7501: "program", process: "process", agent: "agent" };

/** pane.* (0.48: program_status_changed, process, title, cwd, output). */
function describePane(e: Extract<JgEvent, { type: "pane_change" }>, ctx: FeedContext, now: number): FeedItem | null {
  if (!e.pane) return null;
  const raw = isObj(e.raw) ? e.raw : {};
  const who = paneWho(ctx, e.pane);
  const at = msTime(raw.at_ms) ?? parseTime(raw.at) ?? now;
  const base = { id: newId("live-"), at, agent: who.agent, project: projectName(e.project) ?? projectName(who.project), task: null, pane: e.pane, source: "live" as const };
  switch (e.what) {
    case "program_status_changed": {
      const ps = isObj(raw.program_status) ? raw.program_status : {};
      const s = agentStatus(str(ps.state));
      const spec = BOARD_STATUS[s];
      const msg = str(ps.msg);
      const src = PROGRAM_SOURCE[str(ps.source) ?? ""] ?? str(ps.source);
      const progress = typeof ps.progress === "number" ? ` ${Math.round(ps.progress)}%` : "";
      const text = `${who.label} ${AGENT_PHRASE[s]}${progress}${msg ? `: ${short(msg)}` : ""}${src && src !== "agent" ? ` (${src})` : ""}`;
      // Progress updates of one pane merge; a state change is its own row.
      const group = s === "working" && progress ? `progress:${e.pane}` : null;
      return { ...base, kind: who.agent ? "agent" : "pane", glyph: spec.glyph, tone: spec.tone, text, group };
    }
    case "process": {
      const name = str(raw.name) ?? str(raw.cmdline) ?? "a program";
      const exited = str(raw.state) === "exited";
      const code = typeof raw.exit_code === "number" ? ` (exit ${raw.exit_code})` : "";
      return { ...base, kind: "pane", glyph: exited ? "■" : "▶", tone: exited ? "muted" : "info", text: `${who.label} ${exited ? "exited" : "started"} ${short(name, 40)}${code}`, group: null };
    }
    case "title": {
      const title = str(raw.title);
      if (!title) return null;
      return { ...base, kind: "pane", glyph: "✎", tone: "muted", text: `${who.label} title: ${short(title)}`, group: `title:${e.pane}` };
    }
    case "cwd": {
      const cwd = str(raw.cwd);
      if (!cwd) return null;
      return { ...base, kind: "pane", glyph: "⌂", tone: "muted", text: `${who.label} in ${short(cwd)}`, group: `cwd:${e.pane}` };
    }
    case "output":
      return { ...base, kind: "pane", glyph: "›", tone: "muted", text: `${who.label} printed output`, group: `output:${e.pane}` };
  }
  return null;
}

const CONFIRM_OUTCOME: Record<string, [string, string, Tone]> = {
  confirmed: ["confirmed", "✔", "ok"],
  confirmed_kind: ["confirmed (for this kind)", "✔", "ok"],
  denied: ["denied", "✖", "error"],
  timed_out: ["timed out", "⊘", "muted"],
};

/** host.notify / host.confirm_* (host.seen is bookkeeping: not shown). */
function describeHost(e: Extract<JgEvent, { type: "host" }>, ctx: FeedContext, now: number): FeedItem | null {
  const raw = isObj(e.raw) ? e.raw : {};
  const at = msTime(raw.at_ms) ?? now;
  const pane = str(raw.pane);
  const who = pane ? ctx.paneAgent(pane) : null;
  const base = { id: newId("live-"), at, kind: "notify" as const, agent: who?.name ?? null, project: projectName(ctx.project()), task: null, pane, source: "live" as const, group: null };
  const tool = str(raw.tool) ?? "action";
  switch (e.what) {
    case "notify": {
      const title = str(raw.title) ?? "notification";
      const body = str(raw.body);
      return { ...base, glyph: "•", tone: "info", text: body ? `${title}: ${short(body)}` : title };
    }
    case "confirm_pending": {
      const why = str(raw.why);
      return { ...base, glyph: "◔", tone: "warn", text: `waiting for confirm on host: ${tool}${who ? ` in ${who.name}` : ""}${why ? ` (${short(why, 40)})` : ""}` };
    }
    case "confirm_resolved": {
      const [word, glyph, tone] = CONFIRM_OUTCOME[str(raw.outcome) ?? ""] ?? [str(raw.outcome) ?? "resolved", "·", "muted" as Tone];
      return { ...base, glyph, tone, text: `${tool} ${word} on host` };
    }
  }
  return null;
}

/** ci.* and notify.* (ledger kinds the bridge passes as `unknown`; also any ledger-shaped event). */
function describeCi(kind: string, raw: Record<string, unknown>, ctx: FeedContext, now: number): FeedItem | null {
  const data = isObj(raw.data) ? raw.data : raw;
  const at = parseTime(raw.at) ?? now;
  const project = projectName(str(raw.project)) ?? projectName(ctx.project());
  const task = str(raw.task) ?? str(data.task);
  const base = { id: newId("live-"), at, agent: null, project, task, pane: null, source: "live" as const, group: null };
  const sha = str(data.sha);
  const on = [str(data.branch), sha ? sha.slice(0, 7) : null].filter(Boolean).join(" @ ");
  const wf = str(data.workflow) ?? "CI";
  switch (kind) {
    case "ci.run": {
      const conclusion = (str(data.conclusion) ?? "").toLowerCase();
      const ok = conclusion === "success";
      const bad = ["failure", "failed", "timed_out", "cancelled", "startup_failure"].includes(conclusion);
      return { ...base, kind: "ci", glyph: ok ? "✔" : bad ? "✖" : "◐", tone: ok ? "ok" : bad ? "error" : "info", text: `${wf} ${conclusion || "running"}${on ? ` on ${on}` : ""}` };
    }
    case "ci.failed":
      return { ...base, kind: "ci", glyph: "✖", tone: "error", text: `${wf} failed${on ? ` on ${on}` : ""}` };
    case "ci.watch":
      return { ...base, kind: "ci", glyph: "◌", tone: "muted", text: `watching CI${on ? ` for ${on}` : ""}` };
    case "ci.settled":
      return { ...base, kind: "ci", glyph: "●", tone: "muted", text: `CI settled${on ? ` for ${on}` : ""}` };
    case "ci.fix":
      return { ...base, kind: "ci", glyph: "○", tone: "accent", text: `fix task added for ${wf}${task ? `: ${task}` : ""}` };
    case "ci.limit":
      return { ...base, kind: "ci", glyph: "⚠", tone: "warn", text: `CI fix limit reached${on ? ` on ${on}` : ""}` };
    case "notify.sent": {
      const title = str(data.title) ?? "notification sent";
      return { ...base, kind: "notify", glyph: "•", tone: "info", text: title };
    }
  }
  if (kind.startsWith("ci.")) return { ...base, kind: "ci", glyph: "·", tone: "muted", text: kind };
  return null;
}

/** One decoded event → a feed row, or null for events the feed does not show. */
export function describeEvent(e: JgEvent, ctx: FeedContext, now = Date.now()): FeedItem | null {
  if (e.type === "pane_change") return describePane(e, ctx, now);
  if (e.type === "host") return describeHost(e, ctx, now);
  if (e.type === "unknown") return describeCi(e.kind, isObj(e.raw) ? e.raw : {}, ctx, now);
  if (e.type === "agent_status") {
    if (!e.pane) return null;
    const who = ctx.paneAgent(e.pane);
    if (!who) return null; // a plain shell: not an agent event
    const s = agentStatus(e.status);
    const spec = BOARD_STATUS[s];
    return {
      id: newId("live-"),
      at: now,
      kind: "agent",
      glyph: spec.glyph,
      tone: spec.tone,
      text: `${who.name} ${AGENT_PHRASE[s]}`,
      agent: who.name,
      project: projectName(e.project) ?? projectName(who.project),
      task: null,
      pane: e.pane,
      source: "live",
    };
  }
  if (e.type !== "ledger" || e.family === "operator") return null;

  const at = parseTime(e.at) ?? now;
  const project = projectName(e.project) ?? projectName(ctx.project());
  const data = isObj(e.data) ? e.data : {};
  const taskId = e.task ?? str(data.task);
  const t = taskId ? ctx.task(taskId) : null;
  const taskLabel = taskId ? (t ? `${taskId} ${t.title}` : taskId) : "";
  const agent = e.agent ?? str(data.agent) ?? str(data.holder) ?? t?.assignee ?? null;
  const action = e.action.toLowerCase();
  const base = { id: newId("live-"), at, project, task: taskId, pane: null, source: "live" as const };

  switch (e.family) {
    case "task": {
      const status = TASK_ACTION[action];
      const spec = status ? TASK_STATUS[status] : { glyph: "·", tone: "muted" as Tone };
      let text: string;
      if (status === "claimed" && agent) text = `${agent} claimed ${taskLabel}`;
      else if (status === "done" && agent) text = `${agent} finished ${taskLabel}`;
      else if (status === "review") text = `gate failed: ${taskLabel}`;
      else text = `${taskLabel} ${status ? TASK_PHRASE[status] : action}`;
      return { ...base, kind: "task", glyph: spec.glyph, tone: spec.tone, text: text.trim(), agent };
    }
    case "review": {
      const lane = str(data.lane) ?? str(data.focus);
      if (action.startsWith("approve")) return { ...base, kind: "review", glyph: "✔", tone: "ok", text: `${taskLabel} approved${lane ? ` (${lane})` : ""}`, agent };
      if (action.startsWith("reject")) return { ...base, kind: "review", glyph: "✖", tone: "error", text: `${taskLabel} rejected${lane ? ` (${lane})` : ""}`, agent };
      return { ...base, kind: "review", glyph: "◇", tone: "review", text: `${taskLabel} awaiting approval${lane ? ` (${lane})` : ""}`, agent };
    }
    case "lease": {
      const glob = str(data.glob) ?? str(data.path);
      const what = glob ?? (taskId ? `for ${taskId}` : "");
      const released = action.startsWith("releas") || action.startsWith("expir");
      const verb = released ? "released" : action.startsWith("request") ? "requested" : "leased";
      const text = `${agent ?? "lease"} ${verb} ${what}`.trim();
      return { ...base, kind: "lease", glyph: released ? "□" : "▣", tone: released ? "muted" : "accent", text, agent };
    }
    case "agent": {
      const name = agent ?? "agent";
      const left = action.includes("left") || action.includes("stop") || action.includes("gone");
      const joined = action.includes("join") || action.includes("add") || action.includes("start");
      const text = left ? `${name} left` : joined ? `${name} joined` : `${name} ${action}`;
      return { ...base, kind: "agent", glyph: left ? "○" : "◆", tone: left ? "muted" : "agent", text, agent };
    }
  }
  return null;
}

/** `report` → one row per task (its latest known outcome), times when the report has them. */
export function fromReport(v: unknown, now = Date.now()): FeedItem[] {
  if (!isObj(v) || !Array.isArray(v.tasks)) return [];
  const fallback = parseTime(v.since) ?? now;
  const out: FeedItem[] = [];
  for (const t of v.tasks) {
    if (!isObj(t)) continue;
    const id = str(t.id);
    if (!id) continue;
    const status = (str(t.status) ?? "done") as TaskStatus;
    const spec = TASK_STATUS[status] ?? TASK_STATUS.done;
    const agent = str(t.agent) ?? str(t.assignee);
    const at =
      parseTime(t.done_at) ?? parseTime(t.finished_at) ?? parseTime(t.updated_at) ?? parseTime(t.at) ?? parseTime(t.claimed_at) ?? fallback;
    const commit = str(t.commit);
    const label = `${id} ${str(t.title) ?? ""}`.trim();
    const phrase = status === "done" && agent ? `${agent} finished ${label}` : `${label} ${TASK_PHRASE[status] ?? status}`;
    out.push({
      id: `report-${id}`,
      at,
      kind: status === "approval" ? "review" : "task",
      glyph: spec.glyph,
      tone: spec.tone,
      text: commit ? `${phrase} · commit ${commit.slice(0, 7)}` : phrase,
      agent,
      project: projectName(str(t.project)),
      task: id,
      pane: null,
      source: "report",
    });
  }
  return out;
}

// ---------------------------------------------------------------- filtering and grouping

export interface FeedFilter {
  kinds: FeedKind[];
  agent: string | null;
  project: string | null;
}

export function filterItems(items: readonly FeedItem[], f: FeedFilter): FeedItem[] {
  return items.filter(
    (i) => f.kinds.includes(i.kind) && (!f.agent || i.agent === f.agent) && (!f.project || !i.project || i.project === f.project),
  );
}

/** Newest first. */
export function sortItems(items: readonly FeedItem[]): FeedItem[] {
  return [...items].sort((a, b) => b.at - a.at);
}

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day header of `at`: TODAY, YESTERDAY or e.g. 29 DEC. */
export function dayLabel(at: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86400000);
  if (days <= 0) return "TODAY";
  if (days === 1) return "YESTERDAY";
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()].toUpperCase()}`;
}

/** HH:MM, local time. */
export function clock(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export interface FeedGroup {
  label: string;
  items: FeedItem[];
}

/** Items (newest first) grouped by day, in order. */
export function groupByDay(items: readonly FeedItem[], now = Date.now()): FeedGroup[] {
  const out: FeedGroup[] = [];
  for (const i of sortItems(items)) {
    const label = dayLabel(i.at, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(i);
    else out.push({ label, items: [i] });
  }
  return out;
}

/** Distinct agents / projects in the feed, for the filter menus. */
export function distinct(items: readonly FeedItem[], key: "agent" | "project"): string[] {
  const set = new Set<string>();
  for (const i of items) {
    const v = i[key];
    if (v) set.add(v);
  }
  return [...set].sort();
}

/** `item` merged into the latest row of its group (within COALESCE_MS), or null. */
export function coalesce(items: readonly FeedItem[], item: FeedItem): FeedItem | null {
  if (!item.group) return null;
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i];
    if (x.group !== item.group) continue;
    if (item.at - x.at > COALESCE_MS) return null;
    const count = (x.count ?? 1) + 1;
    const base = item.text.replace(/ ×\d+$/, "");
    return { ...item, id: x.id, count, text: `${base} ×${count}` };
  }
  return null;
}

// ---------------------------------------------------------------- the feed

export type Feed = ReturnType<typeof createFeed>;

/** A feed over `store`: follows its event loop and loads `report` history on demand. */
export function createFeed(store: Store, max = FEED_MAX) {
  const items = signal<FeedItem[]>([]);
  const history = signal<"none" | "loading" | "loaded" | "error">("none");
  const historyError = signal<string | null>(null);
  /** Live items added since `markSeen` (the Activity unread dot). */
  const unseen = signal(0);
  const ctx = storeContext(store);

  function add(list: FeedItem[]): void {
    if (list.length === 0) return;
    const next = [...items(), ...list];
    items.set(next.length > max ? next.slice(next.length - max) : next);
  }

  function record(events: JgEvent[], receivedAt = Date.now()): void {
    const fresh: FeedItem[] = [];
    let list = items();
    let merged = false;
    for (const e of events) {
      const item = describeEvent(e, ctx, receivedAt);
      if (!item) continue;
      const out = coalesce([...list, ...fresh], item);
      if (out) {
        // Merged into an earlier row (in the feed or this batch).
        const i = fresh.findIndex((x) => x.id === out.id);
        if (i >= 0) fresh[i] = out;
        else {
          list = list.map((x) => (x.id === out.id ? out : x));
          merged = true;
        }
      } else fresh.push(item);
    }
    if (merged) items.set(list);
    add(fresh);
    const counted = fresh.filter((i) => !i.group).length;
    if (counted > 0) unseen.set(unseen() + counted);
  }

  // Follow the store's loop for the app's life (replays its buffer first).
  store.onEvents(record);

  /** Loads `report` task history once (again after an error). */
  async function loadHistory(): Promise<void> {
    if (history() === "loading" || history() === "loaded") return;
    history.set("loading");
    try {
      const rows = fromReport(await store.report());
      const seen = new Set(items().map((i) => i.id));
      add(rows.filter((r) => !seen.has(r.id)));
      history.set("loaded");
      historyError.set(null);
    } catch (e) {
      historyError.set(e instanceof Error ? e.message : String(e));
      history.set("error");
    }
  }

  return {
    items,
    history,
    historyError,
    loadHistory,
    unseen,
    /** The view has shown every item: clears the unread dot. */
    markSeen: () => {
      if (unseen() !== 0) unseen.set(0);
    },
    /** Records events as the loop would (tests, replays). */
    record,
    clear: () => {
      items.set([]);
      unseen.set(0);
    },
  };
}

const feeds = new WeakMap<Store, Feed>();

/** The feed of `store`, created (and its tap installed) on first use. */
export function activityFeed(store: Store): Feed {
  let f = feeds.get(store);
  if (!f) {
    f = createFeed(store);
    feeds.set(store, f);
  }
  return f;
}

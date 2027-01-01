// The v4 agent model (design/v4-SPEC.md §2, §3.1, §3.5, §5): one status per
// agent, the needs-input state parsed from the pane screen, the transcript
// parsed from the scrollback, the attention items of the Inbox, OS
// notification / badge hooks, and the per-agent prompt queue.
//
// API gaps this fills in on the client (bridge/API_GAPS.txt 31–35):
// - needs-input: after a pane's output goes quiet (debounced `pane.output`
//   events), read its screen and run the bridge's `detect_needs_input`.
//   Host confirms (`pending_confirms`) count too. It clears itself: panes with
//   a prompt are re-read until the prompt leaves.
// - transcript: `parse_transcript` over the polled scrollback, incrementally.
// - prompt queue: held here, in memory, lost on quit (`QUEUE_IS_VOLATILE`).
// - lease requests to the user: no operator call yet; `setLeaseRequests`
//   feeds them when one exists (empty until then).
//
// The pure parts (agentStateOf, attentionItemsOf, TranscriptCache) are
// exported for the screens' tests; `createAgentModel` is wired into the store.

import { batch, computed, Notifications, signal } from "nsh";
import { Jg } from "jonggrang-native";
import type { Agent, AgentSummary, Approval, HostConfirm, JgEvent, Pane, ReviewQueue, TaskSummary } from "./types";

// --------------------------------------------------------------- types

/** §2: one status everywhere (rows, cards, pills, notifications). */
export type AgentState = "needs-you" | "failed" | "blocked" | "working" | "idle" | "done";

/** Highest priority first: needs-you > failed > blocked > working > idle > done. */
export const STATE_PRIORITY: readonly AgentState[] = ["needs-you", "failed", "blocked", "working", "idle", "done"];

/** One answer of a prompt: `key` is what `pane_keys` sends ("1", "y", "Escape"). */
export interface InputOption {
  key: string;
  label: string;
  selected?: boolean;
}

/** An agent waiting for the user (the bridge's `NeedsInput`, parsed from its screen). */
export interface NeedsInput {
  kind: "permission" | "question" | "yes_no";
  title: string;
  question: string;
  command?: string | null;
  reason?: string | null;
  options: InputOption[];
  raw_box: string;
}

/** One parsed transcript block (the bridge's `Item`). */
export type TranscriptItem =
  | { type: "user"; text: string }
  | { type: "assistant"; text: string }
  | {
      type: "tool";
      name: string;
      target?: string | null;
      output: string[];
      lines?: number | null;
      added?: number | null;
      removed?: number | null;
      exit_code?: number | null;
      ok?: boolean | null;
      elapsed?: string | null;
    }
  | { type: "activity"; text: string }
  | {
      type: "status";
      text: string;
      model?: string | null;
      tokens?: string | null;
      context?: string | null;
      elapsed?: string | null;
      working: boolean;
    }
  | { type: "raw"; text: string };

/** A lease another agent asks the user to release (no operator call yet: API gap 35). */
export interface LeaseRequest {
  id: string;
  /** The agent asking. */
  from: string;
  glob: string;
  /** The task holding the lease. */
  task?: string | null;
  reason?: string | null;
  at?: number | null;
}

/** The pure parsers (the native module's; injectable for tests). */
export interface Parsers {
  detectNeedsInput(screen: string, harness: string): NeedsInput | null;
  parseTranscript(scrollback: string, harness: string): TranscriptItem[];
}

/** The bridge's parsers through the native module. */
export const nativeParsers: Parsers = {
  detectNeedsInput: (screen, harness) => JSON.parse(Jg.detectNeedsInput(screen, harness)) as NeedsInput | null,
  parseTranscript: (scrollback, harness) => JSON.parse(Jg.parseTranscript(scrollback, harness)) as TranscriptItem[],
};

/** What one agent's status is made of. */
export interface AgentStateInput {
  /** The agent's own status from team_status (working, idle, stopped, error, ...). */
  agentStatus?: string | null;
  /** Its pane, when it has one. */
  pane?: Pane | null;
  /** Its current task, else its most recent one. */
  task?: TaskSummary | null;
  needsInput?: NeedsInput | null;
  confirm?: HostConfirm | null;
  /** A review of its task waits for the user. */
  reviewForUser?: boolean;
  /** A lease request addressed to the user involves it. */
  leaseRequest?: boolean;
  /** Epoch ms of its pane's last output. */
  lastOutputAt?: number | null;
  now: number;
  /** How long output counts as working (ms, default 5000). */
  workingWindowMs?: number;
  /** The harness (claude, pi, ...): Claude Code's output never counts as working (see agentBusy). */
  harness?: string | null;
}

const DEAD = new Set(["stopped", "gone", "exited", "dead", "offline"]);

/**
 * The agent is clearly busy: its pane's program_status says working/busy, or (no program_status)
 * team_status says working. Recent output is not enough: Claude Code repaints its spinner and
 * status line while idle, so a message held until "no output" was never sent.
 */
export function agentBusy(i: Pick<AgentStateInput, "pane" | "agentStatus">): boolean {
  const ps = i.pane?.program_status ?? null;
  return ps ? ps.state === "working" || ps.state === "busy" : i.agentStatus === "working";
}

/** Every state that applies, highest priority first (never empty). */
export function agentStatesOf(i: AgentStateInput): AgentState[] {
  const out = new Set<AgentState>();
  const ps = i.pane?.program_status ?? null;
  const task = i.task?.status ?? null;
  const psKind = ps?.kind ?? null;
  if (i.needsInput || i.confirm || i.reviewForUser || i.leaseRequest) out.add("needs-you");
  if (ps?.state === "blocked" && (psKind === "permission" || psKind === "question")) out.add("needs-you");
  if (task === "review" || ps?.state === "error" || i.agentStatus === "error" || i.agentStatus === "failed") out.add("failed");
  if (task === "blocked" || task === "waiting") out.add("blocked");
  // Recent output is a working hint only where nothing better says so: never for Claude Code
  // (its status line repaints while idle), never when the pane has a program_status.
  const outputCounts = !ps && (i.harness ?? "claude") !== "claude";
  const recent = outputCounts && i.lastOutputAt != null && i.now - i.lastOutputAt < (i.workingWindowMs ?? 5000);
  if (recent || agentBusy(i)) out.add("working");
  if (task === "done" || task === "approval") out.add("done");
  const alive = !DEAD.has(i.agentStatus ?? "");
  if (out.size === 0) out.add(alive ? "idle" : "done");
  return STATE_PRIORITY.filter((s) => out.has(s));
}

/** The one state shown (§2 priority). */
export const agentStateOf = (i: AgentStateInput): AgentState => agentStatesOf(i)[0];

/** Lanes of `a` that wait for the user: not approved and held by no reviewer agent
 * (or named in `userLanes`). */
export function userLanesPending(a: Approval, q: ReviewQueue | null, userLanes: string[] = []): string[] {
  const agentLanes = new Set((q?.reviewers ?? []).map((r) => r.lane));
  return a.lanes.filter((l) => !l.approved && (userLanes.includes(l.lane) || (!l.reviewer && !agentLanes.has(l.lane)))).map((l) => l.lane);
}

// --------------------------------------------------------------- agent views

/** One agent as every v4 surface shows it. */
export interface AgentView {
  id: string;
  name: string;
  role: string | null;
  harness: string;
  pane: string | null;
  task: TaskSummary | null;
  state: AgentState;
  /** Every state that applies, highest first. */
  states: AgentState[];
  /** Clearly busy (agentBusy): the composer queues only then. Always set by the model
   * (optional so hand-built views in tests need not name it). */
  busy?: boolean;
  needsInput: NeedsInput | null;
  confirm: HostConfirm | null;
  unseen: boolean;
  lastOutputAt: number | null;
  /** The last activity line for the sidebar row (the question, the gate, the program's message). */
  activity: string | null;
}

// --------------------------------------------------------------- attention

export type AttentionSection = "needs-you" | "reviews" | "failed" | "done";
export type AttentionKind = "permission" | "question" | "yes_no" | "confirm" | "lease" | "review" | "failed" | "done";

/** The §3.5 section order. */
export const ATTENTION_SECTIONS: readonly AttentionSection[] = ["needs-you", "reviews", "failed", "done"];

/** One Inbox item. It leaves on its own when its cause ends. */
export interface AttentionItem {
  /** Stable while the cause lasts (`kind:agent|task|confirm id`). */
  id: string;
  section: AttentionSection;
  kind: AttentionKind;
  agent: string | null;
  pane: string | null;
  task: TaskSummary | null;
  /** "wants to run a command", "asks you", "finished", "gate failed", ... */
  verb: string;
  /** Epoch ms the app first saw it. */
  since: number;
  needsInput?: NeedsInput | null;
  confirm?: HostConfirm | null;
  approval?: Approval | null;
  /** The user's lanes still to approve (review items). */
  lanes?: string[];
  lease?: LeaseRequest | null;
}

export interface AttentionInput {
  views: AgentView[];
  tasks: TaskSummary[];
  reviewQueue: ReviewQueue | null;
  confirms: HostConfirm[];
  leaseRequests: LeaseRequest[];
  userLanes?: string[];
  /** id → first seen (epoch ms); missing ids take `now`. */
  firstSeen?: Record<string, number>;
  now: number;
}

const VERBS: Record<AttentionKind, string> = {
  permission: "wants to run a command",
  question: "asks you",
  yes_no: "asks you",
  confirm: "waits for your confirm",
  lease: "asks for a lease",
  review: "review waiting for you",
  failed: "gate failed",
  done: "finished",
};

/** The Inbox items in §3.5 order: needs you, reviews for you, failed gates, done · unread. */
export function attentionItemsOf(i: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  const seen = i.firstSeen ?? {};
  const taskOf = (id: string | null | undefined) => (id ? (i.tasks.find((t) => t.id === id) ?? null) : null);
  const push = (it: Omit<AttentionItem, "since" | "verb"> & { verb?: string }) =>
    out.push({ ...it, verb: it.verb ?? VERBS[it.kind], since: seen[it.id] ?? i.now });
  const byPane = new Map(i.views.filter((v) => v.pane).map((v) => [v.pane as string, v]));

  for (const v of i.views) {
    if (!v.needsInput) continue;
    push({ id: `${v.needsInput.kind}:${v.name}`, section: "needs-you", kind: v.needsInput.kind, agent: v.name, pane: v.pane, task: v.task, needsInput: v.needsInput });
  }
  for (const c of i.confirms) {
    const v = c.pane ? byPane.get(c.pane) : undefined;
    push({ id: `confirm:${c.id}`, section: "needs-you", kind: "confirm", agent: v?.name ?? null, pane: c.pane, task: v?.task ?? null, confirm: c });
  }
  for (const l of i.leaseRequests) {
    push({ id: `lease:${l.id}`, section: "needs-you", kind: "lease", agent: l.from, pane: i.views.find((v) => v.name === l.from)?.pane ?? null, task: taskOf(l.task), lease: l });
  }
  for (const a of i.reviewQueue?.approvals ?? []) {
    const lanes = userLanesPending(a, i.reviewQueue, i.userLanes);
    if (lanes.length === 0) continue;
    const v = i.views.find((x) => x.name === a.assignee);
    push({ id: `review:${a.task}`, section: "reviews", kind: "review", agent: a.assignee ?? null, pane: v?.pane ?? null, task: taskOf(a.task) ?? { id: a.task, title: a.title, status: "approval", assignee: a.assignee }, approval: a, lanes });
  }
  for (const t of i.tasks) {
    if (t.status !== "review") continue;
    const v = i.views.find((x) => x.name === t.assignee);
    push({ id: `failed:${t.id}`, section: "failed", kind: "failed", agent: t.assignee ?? null, pane: v?.pane ?? null, task: t });
  }
  for (const v of i.views) {
    if (v.state === "failed" && !(v.task && v.task.status === "review")) {
      push({ id: `failed:${v.name}`, section: "failed", kind: "failed", agent: v.name, pane: v.pane, task: v.task, verb: "exited with an error" });
    }
  }
  for (const v of i.views) {
    if (v.unseen && v.state === "done") push({ id: `done:${v.name}`, section: "done", kind: "done", agent: v.name, pane: v.pane, task: v.task });
  }
  return out;
}

/** The amber nav count: open items of the first three sections. */
export const attentionCountOf = (items: AttentionItem[]) => items.filter((x) => x.section !== "done").length;

// --------------------------------------------------------------- transcript

/** A line that starts a transcript block: a tool / reply (`●`, `⏺`), a prompt (`❯`, `>`), pi's `$`. */
const BLOCK_START = /^(?:●|⏺|❯ |> |\$ )/;
const ANCHOR = 512;
const MAX_ITEMS = 2000;

/**
 * parse_transcript over a scrollback that grows (or slides: pane_read returns
 * the last N lines). Only the part after the last block start is re-parsed on
 * each update; finished blocks are parsed once and kept. When the new text
 * does not continue the old one (the pane was cleared), it starts over.
 */
export class TranscriptCache {
  private prev = "";
  private done: TranscriptItem[] = [];
  private tail = "";
  private items: TranscriptItem[] = [];
  /** Parser calls made (tests check the cache is incremental). */
  parses = 0;

  constructor(
    private readonly parse: (text: string) => TranscriptItem[],
  ) {}

  update(text: string): TranscriptItem[] {
    if (text === this.prev) return this.items;
    let added: string;
    // The end of the old text, found again in the new one: what follows it was appended.
    // At most half the old text, so a window that slid by less than half still matches.
    const anchor = this.prev.length >= 16 ? this.prev.slice(-Math.min(ANCHOR, Math.floor(this.prev.length / 2))) : "";
    const at = anchor ? text.lastIndexOf(anchor) : -1;
    if (anchor && at >= 0) {
      added = text.slice(at + anchor.length);
    } else {
      this.done = [];
      this.tail = "";
      added = text;
    }
    this.prev = text;
    this.tail += added;
    const cut = lastBlockStart(this.tail);
    if (cut > 0) {
      const chunk = this.tail.slice(0, cut);
      this.tail = this.tail.slice(cut);
      this.parses += 1;
      this.done.push(...this.parse(chunk));
      if (this.done.length > MAX_ITEMS) this.done = this.done.slice(this.done.length - MAX_ITEMS);
    }
    this.parses += 1;
    this.items = [...this.done, ...(this.tail ? this.parse(this.tail) : [])];
    return this.items;
  }
}

/** Offset of the last line in `text` that starts a block (0 when none past the first line). */
function lastBlockStart(text: string): number {
  let at = 0;
  let pos = 0;
  for (const line of text.split("\n")) {
    if (pos > 0 && BLOCK_START.test(line)) at = pos;
    pos += line.length + 1;
  }
  return at;
}

// --------------------------------------------------------------- prompt queue

/** Queued prompts live in the app only and are lost when it quits (API gap 33). */
export const QUEUE_IS_VOLATILE = true;

/** One queued prompt (one per agent: a new message edits it). */
export interface QueuedPrompt {
  agent: string;
  text: string;
  /** Epoch ms it was queued or last edited. */
  at: number;
  /** Always true until the host has a prompt queue: the chip says it is lost on quit. */
  volatile: boolean;
  /** Why the last send failed (shown on the chip; the text stays queued). */
  error?: string | null;
  /** Epoch ms of that failure: auto-send waits QUEUE_RETRY_MS before trying again. */
  failedAt?: number | null;
}

/** After a failed auto-send, the queued prompt is tried again this much later (ms). */
export const QUEUE_RETRY_MS = 15000;

// --------------------------------------------------------------- the model

/** What the model needs from the store (a subset of `Store`). */
export interface ModelHost {
  agents(): Agent[];
  tasks(): TaskSummary[];
  panes(): Pane[];
  /** The open project's root path (panes of other projects never match an agent by name). */
  projectRoot?(): string | null;
  paneText(): Record<string, string>;
  visiblePanes(): string[];
  confirms(): HostConfirm[];
  reviewQueue(): ReviewQueue | null;
  online(): boolean;
  canAct(): boolean;
  onEvents(fn: (events: JgEvent[], at: number) => void, options?: { replay?: boolean }): () => void;
  watchPane(id: string): () => void;
  paneRead(pane: string, lines?: number, screen?: boolean): Promise<string>;
  paneKeys(pane: string, keys: string[]): Promise<unknown>;
  paneSend(pane: string, text: string, enter?: boolean): Promise<unknown>;
  agentPrompt(agent: string, text: string, wait?: number): Promise<unknown>;
  fail(e: unknown): void;
}

/** An OS notification the model asks for. */
export interface AgentNotice {
  /** Replaces an earlier notice with the same id. */
  id: string;
  kind: "needs-you" | "failed" | "review";
  agent: string | null;
  title: string;
  body: string;
}

export interface AgentModelOptions {
  parsers?: Parsers;
  /** Quiet time after the last output before the screen is parsed (ms). */
  quietMs?: number;
  /** How long output counts as working (ms). */
  workingWindowMs?: number;
  /** Evaluation tick: clock, transitions, notifications, auto-send (ms). */
  tickMs?: number;
  /** Panes with a prompt are re-read this often, so an answer typed in the terminal clears it (ms). */
  recheckMs?: number;
  /** OS notification hook (default: nsh Notifications, errors ignored). */
  notify?: (n: AgentNotice) => void;
  /** Dock / taskbar badge hook (default: nsh Notifications.setBadge). */
  setBadge?: (count: number) => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The harness an agent runs (`claude` when unknown). */
export function harnessOf(a: { harness?: unknown; kind?: unknown }): string {
  const h = typeof a.harness === "string" && a.harness ? a.harness : typeof a.kind === "string" && a.kind ? a.kind : "claude";
  return h;
}

/** The task to show for an agent: its current one, else the latest it was assigned
 * that still says something (review, approval, blocked, done). */
export function taskOfAgent(a: { name: string; task?: unknown }, tasks: TaskSummary[]): TaskSummary | null {
  const cur = typeof a.task === "string" ? tasks.find((t) => t.id === a.task) : undefined;
  if (cur) return cur;
  const mine = tasks.filter((t) => t.assignee === a.name && t.status !== "cancelled" && t.status !== "queued");
  const live = mine.find((t) => t.status === "claimed" || t.status === "running" || t.status === "waiting");
  return live ?? mine[mine.length - 1] ?? null;
}

const trimPath = (p: string) => p.replace(/\/+$/, "");

/**
 * Whether `pane` may belong to the project at `root` (the open project's path): false only when
 * the pane names another project's path (its agent's project, else its own). No root, a bare name
 * (mocks) or a pane without a path: true.
 */
export function paneInRoot(pane: Pane, root: string | null | undefined): boolean {
  if (!root || !root.startsWith("/")) return true;
  const own = pane.agent?.project || pane.project;
  return !own || !own.startsWith("/") || trimPath(own) === trimPath(root);
}

/**
 * The pane of an agent: its `pane` field, else the pane whose agent has its name. With `root`
 * (the open project's path) a pane that says it belongs to another project never matches, by id
 * or by name: every team has a `lead`, and Stop / answers would go into another project's pane.
 */
export function paneOfAgent(a: { name: string; pane?: unknown; status?: string | null }, panes: Pane[], root?: string | null): Pane | null {
  // A gone agent has no pane: a pane with its name belongs to another project's agent.
  if (a.status === "gone") return null;
  const inRoot = (p: Pane) => paneInRoot(p, root);
  // Pane ids repeat across candi sessions (`w1:p1` in each), and pane_list lists only the
  // connection's session: a team in another session has its `pane` id on someone else's pane.
  if (typeof a.pane === "string") {
    const p = panes.find((x) => x.id === a.pane);
    if (p && inRoot(p)) return p;
  }
  return panes.find((p) => p.agent?.name === a.name && inRoot(p)) ?? null;
}

function activityOf(v: Omit<AgentView, "activity">, pane: Pane | null): string | null {
  if (v.needsInput) return v.needsInput.kind === "permission" ? `wants to run ${v.needsInput.command ?? v.needsInput.title}` : v.needsInput.question || v.needsInput.title;
  if (v.confirm) return `waits for your confirm: ${v.confirm.tool}`;
  if (v.state === "failed" && v.task?.status === "review") return `gate failed · ${v.task.id}`;
  return pane?.program_status?.msg ?? null;
}

export type AgentModel = ReturnType<typeof createAgentModel>;

/** The v4 model over `host`. Call `start()` with the store and `stop()` with it. */
export function createAgentModel(host: ModelHost, options: AgentModelOptions = {}) {
  const parsers = options.parsers ?? nativeParsers;
  const quietMs = options.quietMs ?? 1200;
  const windowMs = options.workingWindowMs ?? 5000;
  const tickMs = options.tickMs ?? 1000;
  const recheckMs = options.recheckMs ?? 4000;
  const notify = options.notify ?? defaultNotify;
  const setBadge = options.setBadge ?? defaultBadge;

  // --- state ---
  /** Epoch ms of each pane's last output (pane.output events). */
  const lastOutput = signal<Record<string, number>>({});
  /** Parsed prompts by pane (null entries are dropped). */
  const needsInput = signal<Record<string, NeedsInput>>({});
  const queue = signal<Record<string, QueuedPrompt>>({});
  const leaseRequests = signal<LeaseRequest[]>([]);
  /** Lanes the user holds besides the unassigned ones (e.g. "product"). */
  const userLanes = signal<string[]>([]);
  /** The agent the user is looking at (no notifications for it). */
  const focusedAgent = signal<string | null>(null);
  const clock = signal(Date.now());
  const firstSeen = signal<Record<string, number>>({});
  const transcripts = new Map<string, { harness: string; cache: TranscriptCache }>();

  // --- derived ---
  const views = computed<AgentView[]>(() => {
    const now = clock();
    const tasks = host.tasks();
    const panes = host.panes();
    const ni = needsInput();
    const out = lastOutput();
    const confirms = host.confirms();
    const q = host.reviewQueue();
    const reqs = leaseRequests();
    const lanes = userLanes();
    return (host.agents() as AgentSummary[]).map((a) => {
      const pane = paneOfAgent(a, panes, host.projectRoot?.());
      const task = taskOfAgent(a, tasks);
      const paneId = pane?.id ?? null;
      const needs = paneId ? (ni[paneId] ?? null) : null;
      const confirm = paneId ? (confirms.find((c) => c.pane === paneId) ?? null) : null;
      const appr = task ? q?.approvals.find((x) => x.task === task.id) : undefined;
      const reviewForUser = !!appr && userLanesPending(appr, q, lanes).length > 0;
      const leaseRequest = reqs.some((r) => r.from === a.name);
      const lastOutputAt = paneId ? (out[paneId] ?? null) : null;
      const harness = harnessOf(a);
      const states = agentStatesOf({
        harness,
        agentStatus: a.status ?? null,
        pane,
        task,
        needsInput: needs,
        confirm,
        reviewForUser,
        leaseRequest,
        lastOutputAt,
        now,
        workingWindowMs: windowMs,
      });
      const base = {
        id: a.id,
        name: a.name,
        role: a.role ?? null,
        harness,
        pane: paneId,
        task,
        state: states[0],
        states,
        busy: agentBusy({ pane, agentStatus: a.status ?? null }),
        needsInput: needs,
        confirm,
        unseen: !!pane?.unseen,
        lastOutputAt,
      };
      return { ...base, activity: activityOf(base, pane) };
    });
  });

  const liveAgentViews = computed<AgentView[]>(() => {
    const gone = new Set((host.agents() as AgentSummary[]).filter((a) => a.status === "gone").map((a) => a.name));
    return gone.size ? views().filter((v) => !gone.has(v.name)) : views();
  });

  const items = computed<AttentionItem[]>(() =>
    attentionItemsOf({
      views: views(),
      tasks: host.tasks(),
      reviewQueue: host.reviewQueue(),
      confirms: host.confirms(),
      leaseRequests: leaseRequests(),
      userLanes: userLanes(),
      firstSeen: firstSeen(),
      now: clock(),
    }),
  );
  const attentionCount = computed(() => attentionCountOf(items()));

  // --- needs-input detection ---
  const quietTimers = new Map<string, number>();
  const checking = new Set<string>();
  const again = new Set<string>();
  let running = false;
  let tickTimer: number | undefined;
  let lastRecheck = 0;
  let unsubscribe: (() => void) | null = null;

  function harnessOfPane(pane: string): string {
    const panes = host.panes();
    const a = (host.agents() as AgentSummary[]).find((x) => paneOfAgent(x, panes, host.projectRoot?.())?.id === pane);
    return a ? harnessOf(a) : "claude";
  }

  /** Reads `pane`'s screen now and updates its prompt (one read at a time per pane). */
  async function checkPane(pane: string): Promise<NeedsInput | null> {
    if (checking.has(pane)) {
      again.add(pane);
      return needsInput()[pane] ?? null;
    }
    checking.add(pane);
    try {
      const screen = await host.paneRead(pane, undefined, true);
      let found: NeedsInput | null = null;
      try {
        found = parsers.detectNeedsInput(screen, harnessOfPane(pane));
      } catch (e) {
        host.fail(e);
      }
      setNeeds(pane, found);
      return found;
    } catch (e) {
      // A pane that went away has no prompt.
      if (/no pane/.test(message(e))) setNeeds(pane, null);
      return needsInput()[pane] ?? null;
    } finally {
      checking.delete(pane);
      if (again.delete(pane)) void checkPane(pane);
    }
  }

  function setNeeds(pane: string, found: NeedsInput | null): void {
    const cur = needsInput();
    if (!found && !cur[pane]) return;
    if (found && JSON.stringify(cur[pane]) === JSON.stringify(found)) return;
    const next = { ...cur };
    if (found) next[pane] = found;
    else delete next[pane];
    needsInput.set(next);
  }

  /** Parses `pane` once its output has been quiet for `quietMs` (not on every frame). */
  function scheduleCheck(pane: string, delay = quietMs): void {
    const t = quietTimers.get(pane);
    if (t !== undefined) clearTimeout(t);
    quietTimers.set(
      pane,
      setTimeout(() => {
        quietTimers.delete(pane);
        if (running && host.online()) void checkPane(pane);
      }, delay),
    );
  }

  const agentPaneIds = () => {
    const panes = host.panes();
    return (host.agents() as AgentSummary[]).map((a) => paneOfAgent(a, panes, host.projectRoot?.())?.id).filter((x): x is string => !!x);
  };

  function onEvents(events: JgEvent[], at: number): void {
    let out: Record<string, number> | null = null;
    for (const e of events) {
      if (e.type === "pane_change" && e.pane && e.what === "output") {
        out ??= { ...lastOutput() };
        out[e.pane] = at;
        scheduleCheck(e.pane);
      } else if (e.type === "pane_change" && e.pane && e.what === "program_status_changed") {
        scheduleCheck(e.pane, 0);
      } else if (e.type === "agent_status" && e.pane) {
        scheduleCheck(e.pane);
      } else if (e.type === "host" && (e.what === "confirm_pending" || e.what === "confirm_resolved")) {
        // confirms are the store's; the views recompute from them.
      }
    }
    if (out) {
      lastOutput.set(out);
      clock.set(Date.now());
    }
  }

  // --- tick: clock, first-seen, transitions → notifications and auto-send ---
  let prevStates: Record<string, AgentState> = {};
  let prevItems = new Set<string>();
  let prevBadge = -1;
  let primed = false;

  function tick(): void {
    if (!running) return;
    const now = Date.now();
    // Keep the clock moving only while recency matters (working → idle after the window).
    const out = lastOutput();
    if (Object.values(out).some((t) => now - t < windowMs + tickMs)) clock.set(now);
    if (host.online() && now - lastRecheck >= recheckMs) {
      lastRecheck = now;
      for (const pane of Object.keys(needsInput())) void checkPane(pane);
    }
    evaluate(now);
  }

  function evaluate(now = Date.now()): void {
    const vs = views();
    const its = items();
    // First-seen times (ages) for new items; drop the gone ones.
    const fs = firstSeen();
    const ids = new Set(its.map((x) => x.id));
    const nextFs: Record<string, number> = {};
    let changed = false;
    for (const id of ids) {
      nextFs[id] = fs[id] ?? now;
      if (fs[id] === undefined) changed = true;
    }
    if (Object.keys(fs).length !== ids.size) changed = true;
    if (changed) firstSeen.set(nextFs);

    const visible = new Set(host.visiblePanes());
    const focused = (v: { name: string | null; pane: string | null }) => (v.name !== null && v.name === focusedAgent()) || (v.pane !== null && visible.has(v.pane));
    if (primed) {
      for (const v of vs) {
        const was = prevStates[v.name];
        if (was === v.state) continue;
        if ((v.state === "needs-you" || v.state === "failed") && !focused(v)) {
          notify({
            id: `${v.state}:${v.name}`,
            kind: v.state,
            agent: v.name,
            title: v.state === "needs-you" ? `${v.name} needs you` : `${v.name} failed`,
            body: v.activity ?? (v.task ? `${v.task.id} · ${v.task.title}` : ""),
          });
        }
      }
      for (const it of its) {
        if (it.kind !== "review" || prevItems.has(it.id) || focused({ name: it.agent, pane: it.pane })) continue;
        notify({ id: it.id, kind: "review", agent: it.agent, title: "Review ready", body: it.task ? `${it.task.id} · ${it.task.title}` : "" });
      }
    }
    // Auto-send a queued prompt as soon as its agent is not clearly busy (never held forever),
    // unless its pane shows a prompt box; after a failure, wait QUEUE_RETRY_MS.
    for (const v of vs) {
      const q = queue()[v.name];
      if (!q || v.busy || !host.canAct() || awaitingAnswer(v.name)) continue;
      if (q.failedAt != null && now - q.failedAt < QUEUE_RETRY_MS) continue;
      void sendQueued(v.name, true);
    }
    prevStates = Object.fromEntries(vs.map((v) => [v.name, v.state]));
    prevItems = ids;
    primed = true;
    const count = attentionCountOf(its);
    if (count !== prevBadge) {
      prevBadge = count;
      setBadge(count);
    }
  }

  // --- prompt queue ---
  const sending = new Set<string>();

  /**
   * The agent's pane shows a box that reads keys as answers (permission, choice, question, host
   * confirm). Text typed there could pick an option ("1", "y" + Enter), so prompts wait.
   */
  function awaitingAnswer(agent: string): boolean {
    const v = views().find((x) => x.name === agent || x.id === agent);
    if (!v) return false;
    if (v.needsInput || v.confirm) return true;
    const ps = v.pane ? ((host.panes() as Pane[]).find((p) => p.id === v.pane)?.program_status ?? null) : null;
    return ps?.state === "blocked" && (ps.kind === "permission" || ps.kind === "question");
  }

  /** Sends the queued prompt. A failure stays on the chip (error, text kept); `auto` sends never toast. */
  async function sendQueued(agent: string, auto = false): Promise<void> {
    const q = queue()[agent];
    if (!q || sending.has(agent)) return;
    if (awaitingAnswer(agent)) {
      markFailed(agent, q.text, `${agent} is waiting for an answer: answer its prompt first (the message stays queued)`);
      return;
    }
    sending.add(agent);
    try {
      await host.agentPrompt(agent, q.text);
      // Only drop it if it was not edited while sending.
      if (queue()[agent]?.text === q.text) removeQueued(agent);
      lastOutput.set({ ...lastOutput(), ...paneStamp(agent) });
      clock.set(Date.now());
    } catch (e) {
      markFailed(agent, q.text, message(e));
      if (!auto) host.fail(e);
    } finally {
      sending.delete(agent);
    }
  }

  /** Marks the agent's pane as just written to (it is working until output says otherwise). */
  function paneStamp(agent: string): Record<string, number> {
    const v = views().find((x) => x.name === agent);
    return v?.pane ? { [v.pane]: Date.now() } : {};
  }

  function markFailed(agent: string, text: string, error: string): void {
    const cur = queue()[agent];
    if (!cur || cur.text !== text) return;
    queue.set({ ...queue(), [agent]: { ...cur, error, failedAt: Date.now() } });
  }

  function queuePrompt(agent: string, text: string): QueuedPrompt {
    const q: QueuedPrompt = { agent, text, at: Date.now(), volatile: QUEUE_IS_VOLATILE };
    queue.set({ ...queue(), [agent]: q });
    return q;
  }

  function removeQueued(agent: string): void {
    if (!queue()[agent]) return;
    const next = { ...queue() };
    delete next[agent];
    queue.set(next);
  }

  function paneFor(agent: string): string {
    const v = views().find((x) => x.name === agent || x.id === agent);
    if (!v?.pane) throw new Error(`${agent} has no pane`);
    return v.pane;
  }

  const lead = () => (host.agents() as AgentSummary[]).find((a) => a.role === "lead") ?? null;

  return {
    // signals
    lastOutput,
    needsInputByPane: needsInput,
    queue,
    leaseRequests,
    userLanes,
    focusedAgent,
    // derived
    agentViews: views,
    /** agentViews without the agents that left the team (status `gone`): the sidebar and palette
     * list these. agentViews keeps them so board cards still know a past assignee's harness. */
    liveAgentViews,
    attention: items,
    attentionCount,

    /** One agent's view by name or id (null when unknown). */
    agentView: (agent: string) => views().find((v) => v.name === agent || v.id === agent) ?? null,
    /** Items of one §3.5 section. */
    attentionIn: (section: AttentionSection) => items().filter((x) => x.section === section),
    /** Counts for the Inbox header segments. */
    attentionCounts: () => {
      const its = items();
      const n = (s: AttentionSection) => its.filter((x) => x.section === s).length;
      return { needsYou: n("needs-you"), reviews: n("reviews"), failed: n("failed"), done: n("done"), all: attentionCountOf(its) };
    },
    setFocusedAgent: (agent: string | null) => focusedAgent.set(agent),
    setUserLanes: (lanes: string[]) => userLanes.set(lanes),
    /** Lease requests addressed to the user (no operator call yet: API gap 35). */
    setLeaseRequests: (reqs: LeaseRequest[]) => leaseRequests.set(reqs),
    /** Parses a pane's screen now (a screen opening, a test). */
    checkNeedsInput: checkPane,
    /** Re-evaluates transitions now (tests; the tick does it every `tickMs`). */
    evaluateAttention: () => evaluate(),

    // transcript
    /**
     * The agent's transcript, parsed from its polled scrollback. Reactive:
     * call it in a computed or JSX. `watchTranscript(agent)` keeps the
     * scrollback polled while a screen shows it.
     */
    transcript(agent: string): TranscriptItem[] {
      const v = views().find((x) => x.name === agent || x.id === agent);
      if (!v?.pane) return [];
      const text = host.paneText()[v.pane];
      if (text === undefined) return [];
      let c = transcripts.get(v.pane);
      if (!c || c.harness !== v.harness) {
        const harness = v.harness;
        c = { harness, cache: new TranscriptCache((t) => parsers.parseTranscript(t, harness)) };
        transcripts.set(v.pane, c);
      }
      try {
        return c.cache.update(text);
      } catch (e) {
        host.fail(e);
        return [{ type: "raw", text }];
      }
    },
    /** Polls the agent's scrollback for `transcript` until the returned function is called. */
    watchTranscript(agent: string): () => void {
      const v = views().find((x) => x.name === agent || x.id === agent);
      return v?.pane ? host.watchPane(v.pane) : () => undefined;
    },

    // prompt queue
    queuePrompt,
    /** Edits the agent's queued prompt (no-op when none). */
    editQueued(agent: string, text: string): void {
      if (queue()[agent]) queuePrompt(agent, text);
    },
    removeQueued,
    /** Sends the queued prompt now, whatever the agent is doing, unless its pane shows a prompt box. */
    sendQueuedNow: sendQueued,

    // actions
    /**
     * Sends `text` to the agent: at once when it is free, else queued (one chip per agent). It is
     * queued while the agent works or while its pane shows a prompt box (never typed into the box);
     * the chip auto-sends once the agent is idle again.
     */
    async prompt(agent: string, text: string): Promise<"sent" | "queued"> {
      const v = views().find((x) => x.name === agent || x.id === agent);
      const name = v?.name ?? agent;
      // Queued only while clearly busy (program_status) or a prompt box is up; otherwise sent now,
      // and a failure rejects (the composer shows it and keeps the text). The host queues too.
      if (v && (v.busy || queue()[name] || awaitingAnswer(name))) {
        queuePrompt(name, text);
        return "queued";
      }
      await host.agentPrompt(name, text);
      lastOutput.set({ ...lastOutput(), ...paneStamp(name) });
      clock.set(Date.now());
      return "sent";
    },
    /** Answers the agent's prompt with the exact key the CLI expects ("1", "2", "3", "y", "Escape"). */
    async approve(agent: string, key: string): Promise<void> {
      const pane = paneFor(agent);
      await host.paneKeys(pane, [key]);
      setNeeds(pane, null);
      scheduleCheck(pane);
    },
    /** Types into the agent's pane (the Terminal tab, a free-text answer). */
    async typeToPane(agent: string, text: string, enter = true): Promise<void> {
      await host.paneSend(paneFor(agent), text, enter);
    },
    /** Stop (esc): interrupts the agent's turn. */
    async stopAgent(agent: string): Promise<void> {
      await host.paneKeys(paneFor(agent), ["Escape"]);
    },
    /** New task: a prompt to the lead (the lead plans; not task_add). */
    async newTask(text: string): Promise<void> {
      const l = lead();
      if (!l) throw new Error("no lead agent on this board");
      await host.agentPrompt(l.name, text);
    },
    /** The lead agent, or null. */
    leadAgent: lead,

    startModel(): void {
      if (running) return;
      running = true;
      primed = false;
      unsubscribe = host.onEvents(onEvents, { replay: false });
      tickTimer = setInterval(tick, tickMs);
    },
    stopModel(): void {
      running = false;
      unsubscribe?.();
      unsubscribe = null;
      if (tickTimer !== undefined) clearInterval(tickTimer);
      tickTimer = undefined;
      for (const t of quietTimers.values()) clearTimeout(t);
      quietTimers.clear();
    },
    /** Parses every agent pane once (after a snapshot). */
    checkAll(): void {
      for (const p of agentPaneIds()) scheduleCheck(p, 0);
    },
    /** Forgets everything but the queue (disconnect). */
    clearModel(): void {
      batch(() => {
        lastOutput.set({});
        needsInput.set({});
        firstSeen.set({});
        leaseRequests.set([]);
      });
      transcripts.clear();
      prevStates = {};
      prevItems = new Set();
      primed = false;
    },
  };
}

/** nsh Notifications; a build without the capability or the permission shows nothing. */
function defaultNotify(n: AgentNotice): void {
  try {
    Notifications.show({ id: n.id, title: n.title, body: n.body }).catch(() => undefined);
  } catch {
    // no notifications capability
  }
}

function defaultBadge(count: number): void {
  try {
    Notifications.setBadge(count).catch(() => undefined);
  } catch {
    // no notifications capability
  }
}

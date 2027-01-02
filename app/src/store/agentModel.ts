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
// - lease requests: 0.52 hosts list them (`lease_requests`, host.hostLeaseRequests);
//   older hosts have no call and `setLeaseRequests` feeds them (empty until then).
//
// On a 0.50 host (store.agentFeatures()) the host fills these gaps instead:
// - status and needs-input from team_status `state` / `needs_input` and
//   `agent.state` events (answer keys become the approval card's options;
//   labels come from the parsed screen when it shows the same keys);
// - the transcript from `agent_transcript` (cursor; `agent.transcript` events
//   say when to fetch more), pane parsing only for `supported: false`;
// - the queue chip mirrors `agent_prompt_list` (refreshed on `agent.prompt`):
//   edit = cancel + queue, Send now = send_now, the host delivers it;
// - Stop = `agent_interrupt`.
//
// The pure parts (agentStateOf, attentionItemsOf, TranscriptCache) are
// exported for the screens' tests; `createAgentModel` is wired into the store.

import { batch, computed, Notifications, signal } from "nsh";
import { Jg } from "jonggrang-native";
import { qualifyPane } from "./scope";
// Cycle-safe: both modules only call each other's functions at run time.
import { isReadingPrompt, promptVerb } from "../screens/agent/model";
import type {
  Agent,
  AgentFeatures,
  AgentPromptOptions,
  AgentSummary,
  Approval,
  HostConfirm,
  HostLastTool,
  HostNeedsInput,
  HostPromptList,
  HostTranscriptEvent,
  JgEvent,
  Pane,
  ReviewQueue,
  TaskSummary,
  TranscriptPage,
} from "./types";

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
  /** A structured prompt that gets a card although it is a question: Claude Code's plan approval
   * (ExitPlanMode, `plan`) or its AskUserQuestion picker (`choice`). */
  prompt?: "plan" | "choice" | null;
}

/** A plain question the agent ended its turn with (no answer keys, no trust, plan or picker box):
 * the user just replies in the composer; it gets no card and never blocks typing. */
export const isPlainQuestion = (n: NeedsInput | null | undefined): boolean =>
  !!n && n.kind === "question" && n.options.length === 0 && !n.prompt && !isTrustPrompt(n);

/** A plain question reaches the Inbox (nav count, OS notification) only after this long unanswered
 * while the user views its agent; at once when they don't (ms). */
export const QUESTION_HOLD_MS = 120_000;

/** Which structured prompt a parsed box is: the AskUserQuestion picker has a `Type something.`
 * row; the plan box asks to exit plan mode (bypass sessions) or to proceed with `keep planning`. */
export function structuredPromptOf(n: NeedsInput | null | undefined, tool: string | null = null, hostText = ""): "plan" | "choice" | null {
  if (tool === "ExitPlanMode" || /approval for the plan/i.test(hostText)) return "plan";
  if (tool === "AskUserQuestion") return "choice";
  if (!n) return null;
  if (n.options.some((o) => /^type something/i.test(o.label))) return "choice";
  const labels = n.options.map((o) => o.label).join("\n");
  if (/exit plan mode\?/i.test(n.question) || /keep planning/i.test(labels)) return "plan";
  return null;
}

/** The choices a plain question lists (`1. Postgres` / `- SQLite` / `a) …` lines, 2 to 6 of them),
 * as quick replies; none when it lists none. */
export function questionChoices(text: string | null | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*(?:\d{1,2}[.)]|[a-f][.)]|[-*•])\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    // "**Postgres** — the default" → "Postgres"; long lines are prose, not a choice.
    const c = m[1].replace(/\*\*(.+?)\*\*/g, "$1").split(/\s+[—–-]\s+|:\s/)[0].replace(/[`*]/g, "").trim();
    if (c && c.length <= 40) out.push(c);
  }
  return out.length >= 2 && out.length <= 6 ? out : [];
}

/** Claude Code's "Trust this folder?" dialog (the bridge parses it as a question with that
 * title; its keys may be several pane_keys names, e.g. "down enter"). */
export const isTrustPrompt = (n: NeedsInput | null | undefined): boolean => n?.kind === "question" && n.title === "Trust this folder?";

/** The trust dialog's answers: the key that trusts the folder and the one that exits (null when
 * the dialog lists no such row). A cursor list's answer is several keys ("down enter"). */
export function trustKeys(n: NeedsInput | null | undefined): { trust: string | null; exit: string | null } {
  if (!isTrustPrompt(n)) return { trust: null, exit: null };
  const trust = n!.options.find((o) => /^yes\b/i.test(o.label))?.key ?? null;
  const exit = n!.options.find((o) => /^no\b/i.test(o.label))?.key ?? null;
  return { trust, exit };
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

/** A lease another agent asks its holder to release. 0.52 hosts list them (`lease_requests`,
 * `hostId` set) and the operator answers for the holder; older hosts have no call (API gap 35). */
export interface LeaseRequest {
  id: string;
  /** 0.52: the host's request id (lease_keep takes it). */
  hostId?: number | null;
  /** 0.52: the file the requester wants to edit. */
  path?: string | null;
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
  /** Whether the output is recent, decided by the caller (the model's per-pane `recentPanes`, so
   * views need not read the clock); when set, `lastOutputAt`/`now` are not consulted for it. */
  recentOutput?: boolean;
  /** The harness (claude, pi, ...): Claude Code's output never counts as working (see agentBusy). */
  harness?: string | null;
  /** 0.50 team_status `state` (working, needs_input, idle, blocked, failed): when set it decides
   * working, and the pane's program_status and output are not consulted for it. */
  hostState?: string | null;
  /** The user answered the agent's prompt from the app and nothing newer was reported: a
   * program_status still saying `blocked` is stale (F8). */
  answered?: boolean;
  /** The one busy signal (busyOf), decided by the caller: when set it replaces agentBusy for
   * `working`, so the state and the composer / queue / Esc never disagree (BB-01). */
  busy?: boolean;
}

/**
 * A box read off the pane's screen that needs an answer whatever the host's state says (v6 F4:
 * stacked permission prompts after parallel tool calls while the host says `working`): a
 * permission or yes/no prompt, the trust dialog, a plan / picker box or a question with answer
 * rows. A plain question (no rows) is the host's to report: the screen may show an old message.
 */
export const isScreenBox = (n: NeedsInput | null | undefined): boolean =>
  !!n && (n.kind === "permission" || n.kind === "yes_no" || isTrustPrompt(n) || !!n.prompt || n.options.length > 0);

/** The pane's program_status says it is blocked on a prompt (permission, question, trust). */
export const blockedOnPrompt = (ps: { state?: string | null; kind?: string | null } | null | undefined): boolean =>
  ps?.state === "blocked" && (ps.kind === "permission" || ps.kind === "question" || ps.kind === "trust");

const DEAD = new Set(["stopped", "gone", "exited", "dead", "offline"]);
/** candi agent statuses that mean a prompt is up: its screen is parsed at once. */
const NEEDS_STATUS = new Set(["blocked", "needs-you", "needs_input"]);

/**
 * The agent is clearly busy: its pane's program_status says working/busy, or (no program_status)
 * team_status says working. Recent output is not enough: Claude Code repaints its spinner and
 * status line while idle, so a message held until "no output" was never sent.
 */
export function agentBusy(i: Pick<AgentStateInput, "pane" | "agentStatus" | "hostState">): boolean {
  if (i.hostState) return i.hostState === "working";
  const ps = i.pane?.program_status ?? null;
  return ps ? ps.state === "working" || ps.state === "busy" : i.agentStatus === "working";
}

/** A tool call newer than this counts as in flight while the host says idle (BB-H2); the host's
 * own in-flight window (jg-core IN_FLIGHT_MAX_SECS). */
export const TOOL_IN_FLIGHT_SECS = 1800;

/**
 * BB-01: the ONE busy signal every surface uses (state chip, sidebar row, palette, composer Stop,
 * queue, Esc). Busy when any of:
 * - agentBusy: the host's state says working (or, on older hosts, program_status / status);
 * - the host holds a queued prompt for it (the host itself thinks it is busy), unless it needs input;
 * - a hook reported a tool call after the host's last idle (BB-H2: team_status says `idle` while a
 *   long command runs), within TOOL_IN_FLIGHT_SECS;
 * - the pane's program still reports working while the host says idle.
 * Never busy once a Stop from the app showed its interrupt (`stopped`).
 */
export function busyOf(i: {
  pane: Pane | null;
  agentStatus: string | null;
  hostState: string | null;
  stateSince?: number | null;
  lastTool?: HostLastTool | null;
  hostQueued?: boolean;
  stopped?: boolean;
  /** 0.53: the host's state is right as is (working while a tool call is in flight, idle soon
   * after an interrupt): the BB-H2 tool-call and program_status guesses are left out. */
  trustHost?: boolean;
  /** Epoch ms. */
  now: number;
}): boolean {
  if (i.stopped) return false;
  if (agentBusy(i)) return true;
  const st = i.hostState;
  if (st === "needs_input" || st === "failed" || st === "blocked") return false;
  if (i.hostQueued) return true;
  if (st !== "idle" || i.trustHost) return false;
  const at = i.lastTool?.at ?? null;
  if (at != null && i.stateSince != null && at > i.stateSince && i.now / 1000 - at < TOOL_IN_FLIGHT_SECS) return true;
  const ps = i.pane?.program_status ?? null;
  return !!ps && ps.source !== "agent" && (ps.state === "working" || ps.state === "busy");
}

/** Every state that applies, highest priority first (never empty). */
export function agentStatesOf(i: AgentStateInput): AgentState[] {
  const out = new Set<AgentState>();
  const ps = i.pane?.program_status ?? null;
  const task = i.task?.status ?? null;
  if (i.needsInput || i.confirm || i.reviewForUser || i.leaseRequest) out.add("needs-you");
  // A blocked program_status is a hint for hosts without a state (0.49); a 0.50 host's state and
  // the parsed screen decide there, and an answered prompt's stale `blocked` never counts (F8).
  if (!i.hostState && !i.answered && blockedOnPrompt(ps)) out.add("needs-you");
  if (task === "review" || ps?.state === "error" || i.agentStatus === "error" || i.agentStatus === "failed" || i.hostState === "failed") out.add("failed");
  if (task === "blocked" || task === "waiting" || i.hostState === "blocked") out.add("blocked");
  // Recent output is a working hint only where nothing better says so: never for Claude Code
  // (its status line repaints while idle), never when the pane has a program_status.
  const outputCounts = !ps && !i.hostState && (i.harness ?? "claude") !== "claude";
  const recent = outputCounts && (i.recentOutput ?? (i.lastOutputAt != null && i.now - i.lastOutputAt < (i.workingWindowMs ?? 5000)));
  if (recent || (i.busy ?? agentBusy(i))) out.add("working");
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
  /** 0.50: the host's state (working, needs_input, idle, blocked, failed); null on older hosts. */
  hostState?: string | null;
  /** 0.50: Unix seconds it entered `hostState`. */
  stateSince?: number | null;
  /** 0.50: context tokens used and the budget that counts as 100 %; null when unknown. */
  contextTokens?: number | null;
  contextBudget?: number | null;
  /** Stop was pressed from the app and the interrupt has not shown yet: the Stop button reads
   * "Stopping…". Once the pane or the transcript shows it, the agent reads idle (busy false) until
   * the host reports its next state. */
  stopping?: boolean;
}

// --------------------------------------------------------------- Stop

/** Claude Code's interrupt marks: the transcript's `[Request interrupted by user]` and the screen's
 * `⎿  Interrupted · What should Claude do instead?`. */
export const INTERRUPT_RE = /\[Request interrupted by user|Interrupted\s*·\s*What should|^\s*⎿\s*Interrupted\b/im;
/** A harness spinner on the screen: the agent is still in its turn. */
export const SPINNER_RE = /esc to (interrupt|cancel)|ctrl\+c to (interrupt|stop)/i;
/** "Stopping…" without the interrupt showing this long: the Stop button comes back (ms). */
export const STOP_GIVE_UP_MS = 15_000;
/** Harnesses whose spinner always shows while they work: two screens without one in a row after a
 * Stop mean the pane is back at its input prompt. */
const SPINNER_HARNESSES = new Set(["claude", "codex"]);

/** What a screen read after a Stop shows: the interrupt mark, the spinner (still in its turn), or
 * neither (back at the input prompt, for SPINNER_HARNESSES). */
export function stopScreenOf(screen: string): "interrupted" | "spinner" | "quiet" {
  if (SPINNER_RE.test(screen)) return "spinner";
  return INTERRUPT_RE.test(screen) ? "interrupted" : "quiet";
}

/** The host state a Stop was pressed in: the optimistic idle holds while it is unchanged (0.50:
 * team_status `state` and its `state_since`; older hosts: the agent's status and the pane's
 * program_status). */
export function stopKeyOf(a: Pick<AgentSummary, "state" | "state_since" | "status">, pane: Pane | null, hostStates: boolean): string {
  if (hostStates && a.state) return `${a.state}|${a.state_since ?? ""}`;
  return `${a.status ?? ""}|${pane?.program_status?.state ?? ""}`;
}

/** A transcript item from `from` on carries the interrupt mark. */
export function interruptedIn(items: readonly TranscriptItem[] | null | undefined, from = 0): boolean {
  if (!items) return false;
  for (let i = Math.max(0, from); i < items.length; i++) {
    const it = items[i];
    if ((it.type === "user" || it.type === "activity" || it.type === "raw" || it.type === "assistant") && INTERRUPT_RE.test(it.text)) return true;
  }
  return false;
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
  /** Agents whose plain question stays out of the Inbox for now (viewed, asked < QUESTION_HOLD_MS ago). */
  held?: ReadonlySet<string>;
  /** Agent → when its plain question was asked (epoch ms): the item's age. */
  askedAt?: Record<string, number>;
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
  const push = (it: Omit<AttentionItem, "since" | "verb"> & { verb?: string; since?: number }) =>
    out.push({ ...it, verb: it.verb ?? VERBS[it.kind], since: it.since ?? seen[it.id] ?? i.now });
  const byPane = new Map(i.views.filter((v) => v.pane).map((v) => [v.pane as string, v]));

  for (const v of i.views) {
    if (!v.needsInput) continue;
    const plain = isPlainQuestion(v.needsInput);
    if (plain && i.held?.has(v.name)) continue;
    const verb = isTrustPrompt(v.needsInput) ? "asks to trust this folder" : undefined;
    const since = plain ? i.askedAt?.[v.name] : undefined;
    push({ id: `${v.needsInput.kind}:${v.name}`, section: "needs-you", kind: v.needsInput.kind, agent: v.name, pane: v.pane, task: v.task, needsInput: v.needsInput, verb, since });
  }
  for (const c of i.confirms) {
    const v = c.pane ? byPane.get(c.pane) : undefined;
    push({ id: `confirm:${c.id}`, section: "needs-you", kind: "confirm", agent: v?.name ?? null, pane: c.pane, task: v?.task ?? null, confirm: c });
  }
  for (const l of i.leaseRequests) {
    push({ id: `lease:${l.id}`, section: "needs-you", kind: "lease", agent: l.from, pane: i.views.find((v) => v.name === l.from)?.pane ?? null, task: taskOf(l.task), lease: l });
  }
  const listed = new Set<string>();
  for (const a of i.reviewQueue?.approvals ?? []) {
    // BB-02: a task the board already has done (approved here, the queue not read again yet) is
    // no review any more. A rejected one leaves with the queue re-read right after the call.
    const t = taskOf(a.task);
    if (t && (t.status === "done" || t.status === "cancelled")) continue;
    const lanes = userLanesPending(a, i.reviewQueue, i.userLanes);
    const v = i.views.find((x) => x.name === a.assignee);
    listed.add(a.task);
    if (lanes.length === 0) {
      // BB-07: every open lane is a reviewer agent's: still listed under Reviews (never as done),
      // but not counted as waiting for the user.
      push({ id: `review:${a.task}`, section: "reviews", kind: "review", agent: a.assignee ?? null, pane: v?.pane ?? null, task: t ?? { id: a.task, title: a.title, status: "approval", assignee: a.assignee }, approval: a, lanes, verb: REVIEWER_VERB });
      continue;
    }
    push({ id: `review:${a.task}`, section: "reviews", kind: "review", agent: a.assignee ?? null, pane: v?.pane ?? null, task: t ?? { id: a.task, title: a.title, status: "approval", assignee: a.assignee }, approval: a, lanes });
  }
  // BB-07: a task in approval the review queue does not list (no review_list, or not read yet).
  for (const t of i.tasks) {
    if (t.status !== "approval" || listed.has(t.id)) continue;
    const v = i.views.find((x) => x.name === t.assignee);
    push({ id: `review:${t.id}`, section: "reviews", kind: "review", agent: t.assignee ?? null, pane: v?.pane ?? null, task: t, lanes: [] });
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
    // BB-07: a task in approval is listed under Reviews, never as done.
    if (v.unseen && v.state === "done" && v.task?.status !== "approval") push({ id: `done:${v.name}`, section: "done", kind: "done", agent: v.name, pane: v.pane, task: v.task });
  }
  return out;
}

/** The verb of a review whose open lanes are all reviewer agents' (BB-07). */
export const REVIEWER_VERB = "waiting for a reviewer";

/** The amber nav count: open items of the first three sections (a review only a reviewer agent
 * holds waits for nobody here, BB-07). */
export const attentionCountOf = (items: AttentionItem[]) => items.filter((x) => x.section !== "done" && !(x.kind === "review" && x.verb === REVIEWER_VERB)).length;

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

/** Bottom lines of a pane that repaint in place (status line, input box, spinner): never an anchor. */
export const SCROLLBACK_VOLATILE = 8;
/** Lines that must match for a window to continue the kept scrollback. */
const SCROLLBACK_ANCHOR = 4;

/**
 * Merges `win` (the pane's last N lines, read now) onto `prev` (the scrollback kept so far): the
 * window must repeat prev's lines above its volatile bottom, from the window's first line up to
 * that point; what follows replaces prev's bottom. Null when it does not (more new lines than the
 * window holds, a clear, a redraw above the bottom): read the whole scrollback again.
 */
export function mergeScrollback(prev: string, win: string, volatile = SCROLLBACK_VOLATILE): string | null {
  const p = prev.split("\n");
  const w = win.split("\n");
  const end = p.length - volatile;
  if (end < SCROLLBACK_ANCHOR) return null;
  if (!p.slice(end - SCROLLBACK_ANCHOR, end).some((l) => l.trim())) return null;
  // i: where prev[end - 1] sits in the window. Every window line up to it must be prev's too.
  for (let i = SCROLLBACK_ANCHOR - 1; i < w.length; i++) {
    const start = end - 1 - i;
    if (start < 0) break;
    let ok = true;
    for (let k = 0; k <= i; k++) {
      if (w[k] !== p[start + k]) {
        ok = false;
        break;
      }
    }
    if (ok) return [...p.slice(0, end), ...w.slice(i + 1)].join("\n");
  }
  return null;
}

/** The last `n` lines of `text`. */
function lastLines(text: string, n: number): string {
  const lines = text.split("\n");
  return lines.length <= n ? text : lines.slice(lines.length - n).join("\n");
}

// --------------------------------------------------------------- prompt queue

/** On a 0.49 host queued prompts live in the app only and are lost when it quits. A 0.50 host
 * keeps them (`QueuedPrompt.volatile` false, `hostId` set). */
export const QUEUE_IS_VOLATILE = true;

/** One queued prompt (one per agent: a new message edits it). */
export interface QueuedPrompt {
  agent: string;
  text: string;
  /** Epoch ms it was queued or last edited. */
  at: number;
  /** True when only the app holds it (0.49 host): the chip says it is lost on quit. */
  volatile: boolean;
  /** 0.50: its id in the host's queue (agent_prompt_cancel / send_now). */
  hostId?: number | null;
  /** 0.50: its 1-based place in the agent's host queue. */
  position?: number | null;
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
  /** 0.51: the candi session the open project runs in, when pane ids are qualified (team_status's
   * agent `pane` is bare, in that session); null otherwise. */
  paneSession?(): string | null;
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
  agentPrompt(agent: string, text: string, wait?: number, how?: AgentPromptOptions): Promise<unknown>;
  fail(e: unknown): void;
  // 0.50 (used only when `features()` says so)
  features?(): AgentFeatures | null;
  agentTranscript?(agent: string, after?: string | null, limit?: number): Promise<TranscriptPage>;
  agentPromptList?(agent?: string): Promise<HostPromptList>;
  agentPromptCancel?(id: number): Promise<unknown>;
  agentPromptSendNow?(id: number, interrupt?: boolean): Promise<unknown>;
  agentInterrupt?(agent: string, pane?: string): Promise<unknown>;
  // 0.52
  /** The host's open lease requests; null when the host has no lease_requests (the model's own
   * list, fed by setLeaseRequests, is used then). */
  hostLeaseRequests?(): LeaseRequest[] | null;
}

/** Default labels of answer keys when the screen does not name them. */
// No "3": No here. Claude Code's prompt has 3 or 4 rows and the host sends `1 2 3` for both, so a
// 3 may be "Yes, and switch to auto mode". Unparsed digit prompts get an Escape "No" instead.
const KEY_LABELS: Record<string, string> = { "1": "Yes", "2": "Yes, and don't ask again", y: "Yes", n: "No", Escape: "No (esc)" };

/**
 * A 0.50 host's `needs_input` as the approval card's NeedsInput. Answer keys become the options
 * (labels from `parsed`, the prompt read off the screen, when it offers the same keys); no keys is
 * a free-form question.
 */
export function needsInputOfHost(h: HostNeedsInput, parsed: NeedsInput | null = null, pendingCommand: string | null = null, pendingTool: string | null = null): NeedsInput {
  // 0.52: options read off the pane by the host are the prompt's real rows (the screen parse is
  // only for hosts before 0.52 and the `fallback` keys); tool/target name the call it is about.
  const paneRows = h.options_source === "pane" && (h.options ?? []).some((o) => o.label);
  if (h.kind === "trust_folder") {
    const rows = paneRows ? (h.options ?? []).map((o) => ({ key: o.key, label: o.label ?? "" })) : (parsed?.options ?? []);
    return { kind: "question", title: "Trust this folder?", question: parsed?.question || h.text || "", options: rows, raw_box: parsed?.raw_box ?? h.text ?? "" };
  }
  let keys = (h.options ?? []).length ? h.options!.map((o) => o.key) : (h.answer_keys ?? []);
  pendingCommand = h.target || pendingCommand;
  // Plan approval and AskUserQuestion: the host sends Claude's generic permission keys ("Claude
  // needs your permission", `1 2 3`); the rows come from the screen, the kind from the pending tool.
  const structured = structuredPromptOf(parsed, h.tool ?? pendingTool, h.text ?? "");
  if (structured) {
    const hostOpts = (h.options ?? []).filter((o) => o.label).map((o) => ({ key: o.key, label: o.label! }));
    return {
      kind: "question",
      title: parsed?.title || (structured === "plan" ? "Plan ready" : "Question"),
      question: parsed?.question || h.text || "",
      options: parsed?.options.length && !paneRows ? parsed.options : hostOpts,
      raw_box: parsed?.raw_box ?? h.text ?? "",
      prompt: structured,
    };
  }
  // A box on the screen the host reports without keys (a numbered choice): the screen's rows.
  if (keys.length === 0 && parsed?.kind === "question" && parsed.options.length) return parsed;
  // The host read the rows itself: the screen lends only its title, question and command.
  if (paneRows && parsed) parsed = { ...parsed, options: [] };
  // A real 0.50 host sends Claude's `1 2 3` without the `4. No` the screen shows: when the
  // parsed prompt offers every host key, its keys win (so the card keeps its Deny).
  const pk = parsed?.options.map((o) => o.key) ?? [];
  if (keys.length && pk.length > keys.length && keys.every((k) => pk.includes(k))) keys = pk;
  const text = h.text ?? parsed?.question ?? "";
  if (keys.length === 0) {
    return { kind: "question", title: parsed?.title || "Question", question: text, options: [], raw_box: parsed?.raw_box ?? text };
  }
  const yesNo = keys.every((k) => k === "y" || k === "n");
  // An MCP tool call waiting in the transcript (`mcp__jonggrang__task_add`): the bridge's
  // "<server> · <tool>" and its input_summary as the reason, so the card names it before the
  // screen is parsed.
  const mcp = /^mcp__([\w-]+?)__([\w.:-]+)$/.exec((h.tool ?? pendingTool ?? "").trim());
  const hostLabel = (k: string) => (h.options ?? []).find((o) => o.key === k && o.label)?.label;
  const label = (k: string) => parsed?.options.find((o) => o.key === k)?.label ?? hostLabel(k) ?? KEY_LABELS[k] ?? `Option ${k}`;
  return {
    kind: yesNo ? "yes_no" : "permission",
    title: parsed?.title || (yesNo ? "Confirm" : "Permission"),
    question: parsed?.question || text,
    // The host's text is a generic "Claude needs your permission": the command comes from the
    // screen, else the transcript's pending tool call.
    // 0.52: the host's target names the call itself, ahead of the screen parse.
    command: (h.target && !mcp ? h.target : null) ?? parsed?.command ?? (mcp ? `${mcp[1]} · ${mcp[2]}` : null) ?? pendingCommand ?? (yesNo ? null : text),
    reason: parsed?.command ? (parsed.reason ?? null) : mcp ? (pendingCommand ?? parsed?.reason ?? null) : (parsed?.reason ?? null),
    options: [
      // Keys with no label from the screen or KEY_LABELS are left out (no blind "Option 3"
      // button); the Terminal tab still shows the whole prompt.
      ...keys.filter((k) => parsed?.options.some((o) => o.key === k) || !!hostLabel(k) || k in KEY_LABELS).map((k) => ({ key: k, label: label(k) })),
      // Without the screen's labels the digits can't be trusted to hold a "No": Esc denies.
      ...(!yesNo && !parsed?.options.length && !(h.options ?? []).some((o) => o.label) && !keys.includes("Escape") ? [{ key: "Escape", label: KEY_LABELS.Escape }] : []),
    ],
    raw_box: parsed?.raw_box ?? text,
  };
}

/** Which prompt of an agent the host reports: its state_since, plus `pending` on 0.52 (stacked
 * prompts keep the since while one fewer waits). */
export function promptKeyOf(a: Pick<AgentSummary, "state_since" | "needs_input">): number | string | null {
  const p = a.needs_input?.pending;
  return typeof p === "number" ? `${a.state_since ?? ""}:${p}` : (a.state_since ?? null);
}

/** A 0.52 `last_tool` as the sidebar line (verb, target, ±); null when there is none. */
export function lastToolOfHost(t: HostLastTool | null | undefined): string | null {
  if (!t?.name) return null;
  return toolLine({ type: "tool", name: t.name, target: t.input_summary ?? null, output: [], added: t.added ?? null, removed: t.removed ?? null });
}

/** The name of the transcript's last tool call still waiting for its result (`ExitPlanMode`,
 * `AskUserQuestion` while their prompt is up), else null. */
export function pendingToolName(items: readonly TranscriptItem[] | null | undefined): string | null {
  for (let i = (items?.length ?? 0) - 1; i >= 0; i--) {
    const it = items![i];
    if (it.type === "activity" || it.type === "status") continue;
    return it.type === "tool" && it.ok == null ? it.name : null;
  }
  return null;
}

/** The target of the transcript's last tool call still waiting for its result (the command a
 * permission prompt asks about), else null. */
export function pendingToolTarget(items: readonly TranscriptItem[] | null | undefined): string | null {
  for (let i = (items?.length ?? 0) - 1; i >= 0; i--) {
    const it = items![i];
    if (it.type === "activity" || it.type === "status") continue; // the permission_request line comes after the call
    return it.type === "tool" && it.ok == null && it.target ? it.target : null;
  }
  return null;
}

/** A harness slash command as Claude Code stores it (`<command-name>/model</command-name>
 * <command-args>opus</command-args>`, `<local-command-stdout>Set model to …</local-command-stdout>`):
 * the command, its args and output; `caveat` for the `<local-command-caveat>` note (dropped). Null
 * when the text is not one. */
export interface LocalCommand {
  name: string | null;
  args: string | null;
  output: string[];
  failed: boolean;
  caveat: boolean;
}

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

export function localCommandOf(text: string): LocalCommand | null {
  const t = text.replace(ANSI, "").trim();
  if (!/^<(command-name|command-message|command-args|local-command-[\w-]+)>/.test(t)) return null;
  const inner = (tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`).exec(t)?.[1].trim() ?? null;
  if (/^<local-command-caveat>/.test(t) && !/<command-name>|<local-command-std/.test(t)) return { name: null, args: null, output: [], failed: false, caveat: true };
  const raw = inner("command-name") ?? (inner("command-message") ? `/${inner("command-message")}` : null);
  const name = raw ? (raw.startsWith("/") ? raw : `/${raw}`) : null;
  const stdout = inner("local-command-stdout");
  const stderr = inner("local-command-stderr");
  const output = [stdout, stderr].filter((x): x is string => !!x).join("\n").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
  return { name, args: inner("command-args") || null, output, failed: !!stderr && !stdout, caveat: false };
}

/** One page of host transcript events as transcript items: a tool_result fills the tool_use
 * before it; permission requests and system lines are activity. A slash command (Claude Code's
 * `<command-name>` XML, a `system` event since 0.50) is a tool item named `/model` whose output is
 * the `<local-command-stdout>` that follows it. */
export function transcriptItemsOf(events: HostTranscriptEvent[], into: TranscriptItem[] = []): TranscriptItem[] {
  for (const e of events) {
    const cmd = e.kind === "user" || e.kind === "system" ? localCommandOf(e.text || "") : null;
    if (cmd) {
      if (cmd.caveat) continue;
      if (cmd.name) {
        into.push({ type: "tool", name: cmd.name, target: cmd.args, output: cmd.output, ok: !cmd.failed });
        continue;
      }
      // Output alone: it belongs to the command right before it (activity lines aside).
      let at = into.length - 1;
      while (at >= 0 && into[at].type === "activity") at--;
      const last = at >= 0 ? into[at] : null;
      if (last && last.type === "tool" && last.name.startsWith("/") && !last.output.length) into[at] = { ...last, output: cmd.output, ok: !cmd.failed };
      else into.push({ type: "tool", name: "/command", target: null, output: cmd.output, ok: !cmd.failed });
      continue;
    }
    switch (e.kind) {
      case "user":
        into.push({ type: "user", text: e.text });
        break;
      case "assistant":
        into.push({ type: "assistant", text: e.text });
        break;
      case "tool_use":
        into.push({ type: "tool", name: e.name || "Tool", target: e.input_summary ?? null, output: [], ok: null });
        break;
      case "tool_result": {
        const output = (e.text || e.summary || "").split("\n").filter((l) => l !== "");
        // Parallel calls (3 × task_add, then 3 results): a result fills the earliest call still
        // open in the trailing run of tool cards, in call order (events carry no tool_use id).
        let at = -1;
        for (let i = into.length - 1; i >= 0; i--) {
          const it = into[i];
          if (it.type === "activity") continue;
          if (it.type !== "tool") break;
          if (it.ok == null && !it.output.length) at = i;
        }
        const last = at >= 0 ? into[at] : null;
        if (last && last.type === "tool") {
          into[at] = { ...last, output, ok: e.ok ?? null };
        } else {
          into.push({ type: "tool", name: e.name || "Result", target: null, output, ok: e.ok ?? null });
        }
        break;
      }
      case "permission_request":
        into.push({ type: "activity", text: e.text || `permission: ${e.name ?? ""}`.trim() });
        break;
      default:
        if (e.text) into.push({ type: "activity", text: e.text });
    }
  }
  return into;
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
  /** A screen read slower than this is dropped so the next recheck tries again (ms, default 6000). */
  readTimeoutMs?: number;
  /** After an answer, a re-read showing the same prompt is ignored this long: Claude is still
   * redrawing (ms, default 3000). */
  answerGraceMs?: number;
  /** How long a viewed plain question stays out of the Inbox (ms, default QUESTION_HOLD_MS). */
  questionHoldMs?: number;
  /** A pane's output time is recorded at most this often (ms, default 1000): views change at most
   * once per interval per busy agent, not once per event batch. */
  outputStampMs?: number;
  /** A scrollback transcript (no agent_transcript) is read this often (ms, default `tickMs`: 1 Hz). */
  scrollbackPollMs?: number;
  /** Lines of its first read (and of a read that finds no overlap) (default 400). */
  scrollbackLines?: number;
  /** Lines of each later read, merged onto what is kept (mergeScrollback) (default 100). */
  scrollbackDeltaLines?: number;
  /** OS notification hook (default: nsh Notifications, errors ignored). */
  notify?: (n: AgentNotice) => void;
  /** Dock / taskbar badge hook (default: nsh Notifications.setBadge). */
  setBadge?: (count: number) => void;
  /** "Stopping…" gives up after this long without seeing the interrupt (ms, default STOP_GIVE_UP_MS). */
  stopGiveUpMs?: number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Same field values: primitives and references by identity, other objects by their JSON. */
export function sameFields(a: object, b: object): boolean {
  if (a === b) return true;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (x === y) continue;
    if (x === null || y === null || typeof x !== "object" || typeof y !== "object") return false;
    if (JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}
const sameView = (a: AgentView, b: AgentView) => sameFields(a, b);
/** Same list of the same objects (views keep equal objects, so an unchanged list stays the same). */
const sameRefs = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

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
export function paneOfAgent(a: { name: string; pane?: unknown; status?: string | null }, panes: Pane[], root?: string | null, session?: string | null): Pane | null {
  // A gone agent has no pane: a pane with its name belongs to another project's agent.
  if (a.status === "gone") return null;
  const inRoot = (p: Pane) => paneInRoot(p, root);
  // Pane ids repeat across candi sessions (`w1:p1` in each), and pane_list lists only the
  // connection's session: a team in another session has its `pane` id on someone else's pane.
  // 0.51: panes are keyed `<session>/<pane>` and team_status's `pane` is bare in the project's
  // session (`session`), so qualify it first.
  if (typeof a.pane === "string") {
    const want = session ? qualifyPane(a.pane, session) : a.pane;
    const p = panes.find((x) => x.id === want) ?? (want !== a.pane ? panes.find((x) => x.id === a.pane) : undefined);
    if (p && inRoot(p)) return p;
  }
  return panes.find((p) => p.agent?.name === a.name && inRoot(p)) ?? null;
}

/** A tool's name as the activity line says it: `Bash`, `Edit`; MCP tools by their own name
 * (`mcp__jonggrang__link_send` → `link_send`). */
export function toolVerb(name: string): string {
  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  return mcp ? mcp[1] : name;
}

/** One tool item as a sidebar line: verb, target, then `+9 −1` when it changed lines. */
export function toolLine(t: Extract<TranscriptItem, { type: "tool" }>): string {
  const target = (t.target ?? "").replace(/\s+/g, " ").trim();
  const diff = t.added || t.removed ? `+${t.added ?? 0} −${t.removed ?? 0}` : "";
  return [toolVerb(t.name), target, diff].filter(Boolean).join(" ");
}

/** The last tool item of a transcript as a sidebar line (null when it has none). */
export function lastToolLine(items: readonly TranscriptItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.type === "tool") return toolLine(it);
  }
  return null;
}

/** The first dep of `task` that is not done yet (what a waiting task waits on). */
export function pendingDep(task: TaskSummary | null, tasks: TaskSummary[]): string | null {
  for (const d of task?.deps ?? []) {
    const t = tasks.find((x) => x.id === d);
    if (!t || (t.status !== "done" && t.status !== "cancelled")) return d;
  }
  return null;
}

/**
 * The sidebar's second line (§12): what it waits for from you, a failed gate, what it waits on,
 * else its last tool call (verb + target + ±) while it works, else the program's status message.
 * Null: the row says something from its state and role (an idle agent's old tool call is not news).
 */
export function activityOf(v: Omit<AgentView, "activity">, pane: Pane | null, lastTool: string | null = null, tasks: TaskSummary[] = []): string | null {
  if (v.needsInput) {
    if (isTrustPrompt(v.needsInput)) return "Trust this folder?";
    const n = v.needsInput;
    if (n.kind !== "permission") return n.question || n.title;
    // The host's placeholder ("Claude needs your permission") is never shown as a command.
    if (isReadingPrompt(n)) return "Reading prompt…";
    const verb = promptVerb(n);
    // An MCP tool's named sentence ("Wants to add task “…”"); a shell command as itself.
    return /^wants to (run a command|edit a file)$/.test(verb) ? `Wants to run ${n.command ?? n.title}` : verb.charAt(0).toUpperCase() + verb.slice(1);
  }
  if (v.confirm) return `Waits for your confirm: ${v.confirm.tool}`;
  if (v.state === "failed" && v.task?.status === "review") return `Gate failed · ${v.task.id}`;
  if (v.task?.status === "waiting" || v.task?.status === "blocked") {
    const dep = pendingDep(v.task, tasks);
    if (dep) return `Waiting on ${dep}`;
  }
  if (lastTool && (v.state === "working" || v.busy)) return lastTool;
  return pane?.program_status?.msg ?? null;
}

/** How often a working agent the user is not looking at has its transcript read for its
 * activity line (ms). */
export const ACTIVITY_POLL_MS = 5000;

export type AgentModel = ReturnType<typeof createAgentModel>;

/** The v4 model over `host`. Call `start()` with the store and `stop()` with it. */
export function createAgentModel(host: ModelHost, options: AgentModelOptions = {}) {
  const parsers = options.parsers ?? nativeParsers;
  const quietMs = options.quietMs ?? 1200;
  const windowMs = options.workingWindowMs ?? 5000;
  const tickMs = options.tickMs ?? 1000;
  const recheckMs = options.recheckMs ?? 4000;
  const readTimeoutMs = options.readTimeoutMs ?? 6000;
  const answerGraceMs = options.answerGraceMs ?? 3000;
  const holdMs = options.questionHoldMs ?? QUESTION_HOLD_MS;
  const stampMs = options.outputStampMs ?? 1000;
  const sbPollMs = options.scrollbackPollMs ?? tickMs;
  const sbLines = options.scrollbackLines ?? 400;
  const sbDeltaLines = options.scrollbackDeltaLines ?? 100;
  const notify = options.notify ?? defaultNotify;
  const setBadge = options.setBadge ?? defaultBadge;
  const stopGiveUpMs = options.stopGiveUpMs ?? STOP_GIVE_UP_MS;

  // --- state ---
  /** Epoch ms of the last output of each of the open project's agent panes (pane.output events),
   * recorded at most every `stampMs` per pane. */
  const lastOutput = signal<Record<string, number>>({});
  /** The same at full resolution, not reactive: quietness for the recheck sweep. */
  const rawOutput = new Map<string, number>();
  /** Fallback transcripts: each watched pane's scrollback, read by the model (1 Hz deltas). */
  const scrollback = signal<Record<string, string>>({});
  /** Parsed prompts by pane (null entries are dropped). */
  const needsInput = signal<Record<string, NeedsInput>>({});
  const queue = signal<Record<string, QueuedPrompt>>({});
  const ownLeaseRequests = signal<LeaseRequest[]>([]);
  /** The host's list on 0.52, else the model's own. */
  const leaseRequests = computed<LeaseRequest[]>(() => host.hostLeaseRequests?.() ?? ownLeaseRequests());
  /** Lanes the user holds besides the unassigned ones (e.g. "product"). */
  const userLanes = signal<string[]>([]);
  /** The agent the user is looking at (no notifications for it). */
  const focusedAgent = signal<string | null>(null);
  const clock = signal(Date.now());
  const firstSeen = signal<Record<string, number>>({});
  const transcripts = new Map<string, { harness: string; cache: TranscriptCache }>();
  /** 0.50 host transcripts by agent id: items so far and the cursor to fetch from. */
  const hostTx = signal<Record<string, { items: TranscriptItem[]; cursor: string | null; supported: boolean }>>({});
  /** 0.50: agents answered from the app, by name → the state_since of the prompt answered, so the
   * card leaves at once instead of waiting for the host's next agent.state. */
  const answered = signal<Record<string, number | string | null>>({});
  /** 0.50: the last tool line of agents whose transcript nobody watches, by agent id (read at most
   * every ACTIVITY_POLL_MS while they work; only the line and the cursor are kept). */
  const lastTool = signal<Record<string, string>>({});
  /** Stops pressed from the app, by agent name: the host state they were pressed in (stopKeyOf),
   * when, the transcript length then, and whether the interrupt has shown (the pane or the
   * transcript). The agent reads idle once it has, until that host state changes. */
  const stops = signal<Record<string, { key: string; at: number; txFrom: number; quiet: number; stopped: boolean }>>({});
  const features = () => host.features?.() ?? null;
  /** 0.53: the host's agent state is right as is (idle within seconds of an interrupt, working
   * while a tool call is in flight, stacked prompts as needs_input with `pending`), so the app's
   * own guesses for older hosts (optimistic idle after Stop, the quiet-pane box sweep, a screen
   * box over a `working` state) are off. One code path, feature-detected. */
  const trustHost = () => !!features()?.v053 && !!features()?.agent_state;
  const hostQueueOn = () => !!features()?.prompt_queue && !!host.agentPromptList;

  // --- derived ---
  /** Panes whose output is recent (working window): the only clock-dependent part of the views, so
   * a tick changes them only when a pane crosses the window. */
  const recentPanes = computed<string[]>(
    () => {
      const now = clock();
      const out = lastOutput();
      return Object.keys(out).filter((p) => now - out[p] < windowMs).sort();
    },
    { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) },
  );
  /** The previous views by agent id: an equal view keeps its object (consumers do not render again). */
  let prevViews = new Map<string, AgentView>();
  const views = computed<AgentView[]>(() => {
    const recent = new Set(recentPanes());
    const now = Date.now();
    const tasks = host.tasks();
    const panes = host.panes();
    const ni = needsInput();
    const out = lastOutput();
    const confirms = host.confirms();
    const q = host.reviewQueue();
    const reqs = leaseRequests();
    const lanes = userLanes();
    const f = features();
    const trusted = trustHost();
    const done = answered();
    const tools = lastTool();
    const stopMarks = stops();
    const queued = queue();
    const built = (host.agents() as AgentSummary[]).map((a) => {
      const pane = paneOfAgent(a, panes, host.projectRoot?.(), host.paneSession?.());
      const task = taskOfAgent(a, tasks);
      const paneId = pane?.id ?? null;
      const parsed = paneId ? (ni[paneId] ?? null) : null;
      // 0.50: the host's state decides (the parsed screen only lends its labels); before the
      // first report (state null) and on older hosts, the parsed screen.
      const rawHostState = f?.agent_state ? (a.state ?? null) : null;
      // The user answered the prompt: the host still says needs_input until the next hook, but
      // the agent is running again (else it reads Idle while the approved command runs).
      // 0.52 stacked prompts: answering one leaves the state (and its since) as it was with one
      // fewer `pending`: the next prompt is a new one (promptKeyOf), not the answered one.
      const answeredHere = rawHostState === "needs_input" && a.name in done && done[a.name] === promptKeyOf(a);
      // Stop from the app: the interrupt shows in the pane / transcript seconds before the host
      // leaves `working` (e2e: 20 s+). Idle from then until the host's next state change.
      const stop = stopMarks[a.name];
      const stopLive = !!stop && stop.key === stopKeyOf(a, pane, !!f?.agent_state);
      // 0.53: no optimistic idle: "Stopping…" until the host's own state changes (a few seconds).
      const stopped = !trusted && stopLive && (stop.stopped || interruptedIn(hostTx()[a.id]?.items, stop.txFrom));
      const hostState = answeredHere ? "working" : stopped && rawHostState === "working" ? "idle" : rawHostState;
      let needs = parsed;
      if (parsed && parsed.kind === "question" && !parsed.prompt) {
        const structured = structuredPromptOf(parsed);
        if (structured) needs = { ...parsed, prompt: structured };
      }
      if (hostState) {
        const open = hostState === "needs_input" && !!a.needs_input;
        const txItems = hostTx()[a.id]?.items;
        // The host's prompt, with the screen's labels. Otherwise a box on the screen still needs
        // you whatever the host says: the trust dialog comes before Claude's hooks run, and stacked
        // prompts after parallel tool calls leave the host at `working` (v6 F3, F4).
        // 0.53 reports stacked prompts itself (`pending`): only the trust dialog (before any hook) still counts from the screen.
        const screenBox = trusted ? isTrustPrompt(needs) : isScreenBox(needs);
        needs = open ? needsInputOfHost(a.needs_input as HostNeedsInput, parsed, pendingToolTarget(txItems), pendingToolName(txItems)) : screenBox ? needs : null;
      }
      const confirm = paneId ? (confirms.find((c) => c.pane === paneId) ?? null) : null;
      const appr = task ? q?.approvals.find((x) => x.task === task.id) : undefined;
      const reviewForUser = !!appr && userLanesPending(appr, q, lanes).length > 0;
      const leaseRequest = reqs.some((r) => r.from === a.name);
      const lastOutputAt = paneId ? (out[paneId] ?? null) : null;
      const harness = harnessOf(a);
      const busy = busyOf({
        pane,
        agentStatus: a.status ?? null,
        hostState,
        stateSince: hostState ? (a.state_since ?? null) : null,
        lastTool: a.last_tool ?? null,
        hostQueued: queued[a.name]?.hostId != null && !needs,
        stopped,
        trustHost: trusted,
        now,
      });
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
        recentOutput: paneId !== null && recent.has(paneId),
        // Older hosts: "idle" makes program_status / output not count as working.
        hostState: stopped && !hostState ? "idle" : hostState,
        answered: a.name in done,
        busy,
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
        busy,
        stopping: stopLive && !stopped,
        needsInput: needs,
        confirm,
        unseen: !!pane?.unseen,
        lastOutputAt,
        hostState,
        stateSince: hostState ? (a.state_since ?? null) : null,
        contextTokens: a.context_tokens ?? null,
        contextBudget: a.context_budget ?? null,
      };
      const tx = hostTx()[a.id];
      // 0.52: the hooks' last_tool; older hosts: the transcript (open, or read for the line).
      const last = "last_tool" in a ? lastToolOfHost(a.last_tool) : tx?.supported ? lastToolLine(tx.items) : (tools[a.id] ?? null);
      return { ...base, activity: activityOf(base, pane, last, tasks) } as AgentView;
    });
    const next = new Map<string, AgentView>();
    const list = built.map((v) => {
      const old = prevViews.get(v.id);
      const keep = old && sameView(old, v) ? old : v;
      next.set(v.id, keep);
      return keep;
    });
    prevViews = next;
    return list;
  }, { equals: sameRefs });

  const liveAgentViews = computed<AgentView[]>(() => {
    const gone = new Set((host.agents() as AgentSummary[]).filter((a) => a.status === "gone").map((a) => a.name));
    return gone.size ? views().filter((v) => !gone.has(v.name)) : views();
  });

  /** Agent → when the app first saw its current plain question (epoch ms), for hosts without state_since. */
  const questionSeen = new Map<string, number>();
  /** Latest time (epoch ms) a held question leaves the hold: the tick keeps the clock moving until then. */
  let holdUntil = 0;
  const items = computed<AttentionItem[]>(() => {
    const now = clock();
    const vs = views();
    const visible = new Set(host.visiblePanes());
    const held = new Set<string>();
    const askedAt: Record<string, number> = {};
    for (const v of vs) {
      if (!isPlainQuestion(v.needsInput)) {
        questionSeen.delete(v.name);
        continue;
      }
      if (!questionSeen.has(v.name)) questionSeen.set(v.name, now);
      const at = v.stateSince ? v.stateSince * 1000 : questionSeen.get(v.name)!;
      askedAt[v.name] = at;
      const viewed = v.name === focusedAgent() || (v.pane !== null && visible.has(v.pane));
      if (viewed && now - at < holdMs) {
        held.add(v.name);
        holdUntil = Math.max(holdUntil, at + holdMs);
      }
    }
    return attentionItemsOf({
      views: vs,
      tasks: host.tasks(),
      reviewQueue: host.reviewQueue(),
      confirms: host.confirms(),
      leaseRequests: leaseRequests(),
      userLanes: userLanes(),
      firstSeen: firstSeen(),
      now,
      held,
      askedAt,
    });
  }, { equals: (a, b) => a.length === b.length && a.every((x, i) => sameFields(x, b[i])) });
  const attentionCount = computed(() => attentionCountOf(items()));

  // --- needs-input detection ---
  const quietTimers = new Map<string, number>();
  const checking = new Set<string>();
  const again = new Set<string>();
  /** The prompt last answered per pane and when: a re-read within answerGraceMs showing it is stale. */
  const answeredBox = new Map<string, { at: number; json: string }>();
  let running = false;
  let tickTimer: number | undefined;
  let lastRecheck = 0;
  let unsubscribe: (() => void) | null = null;

  /** The name of the agent whose pane is `pane`, or null. */
  function agentOfPane(pane: string): string | null {
    return views().find((v) => v.pane === pane)?.name ?? null;
  }

  function harnessOfPane(pane: string): string {
    const panes = host.panes();
    const a = (host.agents() as AgentSummary[]).find((x) => paneOfAgent(x, panes, host.projectRoot?.(), host.paneSession?.())?.id === pane);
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
      // A read that never answers must not keep the pane in `checking` (a stale card forever).
      let timer: ReturnType<typeof setTimeout> | undefined;
      const screen = await Promise.race([
        host.paneRead(pane, undefined, true),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("pane_read timed out")), readTimeoutMs);
        }),
      ]).finally(() => clearTimeout(timer));
      noteStopScreen(pane, screen);
      let found: NeedsInput | null = null;
      try {
        found = parsers.detectNeedsInput(screen, harnessOfPane(pane));
      } catch (e) {
        host.fail(e);
      }
      const last = answeredBox.get(pane);
      if (found && last && Date.now() - last.at < answerGraceMs && JSON.stringify(found) === last.json) {
        // The box just answered, still on screen: look again once the grace is over.
        scheduleCheck(pane, answerGraceMs);
        return null;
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
    return (host.agents() as AgentSummary[]).map((a) => paneOfAgent(a, panes, host.projectRoot?.(), host.paneSession?.())?.id).filter((x): x is string => !!x);
  };

  /** Reads `pane` now (a new prompt shows at once, perf C2) and again once its output is quiet
   * (the box may still be drawing). */
  function checkNowAndQuiet(pane: string): void {
    if (running && host.online()) void checkPane(pane);
    scheduleCheck(pane);
  }

  function onEvents(events: JgEvent[], at: number): void {
    let out: Record<string, number> | null = null;
    // Only the open project's agent panes are recorded and parsed: not the board TUI pane, not
    // other projects' panes (perf C6).
    let mine: Set<string> | null = null;
    const isMine = (pane: string) => (mine ??= new Set(agentPaneIds())).has(pane);
    for (const e of events) {
      if (e.type === "pane_change" && e.pane && e.what === "output") {
        if (!isMine(e.pane)) continue;
        rawOutput.set(e.pane, at);
        const cur = (out ?? lastOutput())[e.pane];
        if (cur === undefined || at - cur >= stampMs) {
          out ??= { ...lastOutput() };
          out[e.pane] = at;
        }
        scheduleCheck(e.pane);
      } else if (e.type === "pane_change" && e.pane && e.what === "program_status_changed") {
        if (!isMine(e.pane)) continue;
        // A new program_status: an earlier answer no longer hides it (older hosts).
        if (!features()?.agent_state) clearAnswered(agentOfPane(e.pane));
        scheduleCheck(e.pane, 0);
      } else if (e.type === "agent_status" && e.pane) {
        if (!isMine(e.pane)) continue;
        if (NEEDS_STATUS.has(e.status ?? "")) checkNowAndQuiet(e.pane);
        else scheduleCheck(e.pane);
      } else if (e.type === "host" && (e.what === "confirm_pending" || e.what === "confirm_resolved")) {
        // confirms are the store's; the views recompute from them.
      } else if (e.type === "agent_transcript" && e.agent) {
        const id = idOf(e.agent);
        if (id && (txWatchers.has(id) || hostTx()[id])) {
          if (e.reset) resetTx(id);
          void fetchTranscript(id);
        } else if (id) {
          if (e.reset) actCursor.delete(id);
          actDirty.add(id);
        }
      } else if (e.type === "agent_prompt") {
        if (hostQueueOn()) void refreshHostQueue();
      } else if (e.type === "agent_state" && e.agent) {
        // A new state: an earlier answer no longer hides anything.
        clearAnswered(nameOf(e.agent));
        // A new prompt: its labels come from the screen, read now rather than after quietMs.
        if (e.state === "needs_input") {
          const pane = views().find((v) => v.id === e.agent || v.name === e.agent)?.pane;
          if (pane) checkNowAndQuiet(pane);
        }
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
    // A held question leaves the hold only when the clock moves past it.
    if (Object.values(out).some((t) => now - t < windowMs + tickMs) || now < holdUntil + tickMs) clock.set(now);
    pollActivity(now);
    sweepStops(now);
    if (host.online() && now - lastRecheck >= recheckMs) {
      lastRecheck = now;
      for (const pane of sweepPanes(now)) void checkPane(pane);
    }
    evaluate(now);
  }

  /** Drops Stop marks whose host state changed (or that gave up), and reads the screens of agents
   * still stopping (one read at a time per pane: at most once per tick). */
  function sweepStops(now: number): void {
    const marks = stops();
    const names = Object.keys(marks);
    if (names.length === 0) return;
    const f = features();
    const panes = host.panes();
    let next: typeof marks | null = null;
    for (const name of names) {
      const m = marks[name];
      const a = agentById(name);
      const pane = a ? paneOfAgent(a, panes, host.projectRoot?.(), host.paneSession?.()) : null;
      if (!a || m.key !== stopKeyOf(a, pane, !!f?.agent_state) || (!m.stopped && now - m.at > stopGiveUpMs)) {
        next ??= { ...marks };
        delete next[name];
        continue;
      }
      // 0.53: the host's state says when it stopped; no screen reads for it.
      if (!m.stopped && pane && host.online() && !trustHost()) void checkPane(pane.id);
    }
    if (next) stops.set(next);
  }

  /** A screen read of a pane whose agent is stopping: the interrupt mark, or (Claude Code, codex)
   * two reads in a row without the spinner, mark it stopped. */
  function noteStopScreen(pane: string, screen: string): void {
    const name = agentOfPane(pane);
    const m = name ? stops()[name] : undefined;
    if (!name || !m || m.stopped) return;
    const seen = stopScreenOf(screen);
    const quiet = seen === "spinner" ? 0 : m.quiet + 1;
    const stopped = seen === "interrupted" || (quiet >= 2 && SPINNER_HARNESSES.has(harnessOfPane(pane)));
    if (quiet === m.quiet && !stopped) return;
    stops.set({ ...stops(), [name]: { ...m, quiet, stopped } });
  }

  /** The transcript of a stopping agent showed the interrupt. */
  function markStopped(ref: string): void {
    const a = agentById(ref);
    const m = a ? stops()[a.name] : undefined;
    if (!a || !m || m.stopped) return;
    stops.set({ ...stops(), [a.name]: { ...m, stopped: true } });
  }

  /**
   * The panes to read again on a recheck: those showing a prompt (until it leaves), those whose
   * program_status or host state says they wait on one the screen has not shown yet (the trust
   * dialog from before the app connected), and those of working agents whose output went quiet
   * (a box that stopped the spinner, v6 F4).
   */
  function sweepPanes(now: number): string[] {
    const out = new Set(Object.keys(needsInput()));
    const panes = host.panes() as Pane[];
    for (const v of views()) {
      if (!v.pane || v.needsInput || out.has(v.pane)) continue;
      const ps = panes.find((p) => p.id === v.pane)?.program_status ?? null;
      const waits = blockedOnPrompt(ps) || v.hostState === "needs_input";
      const at = rawOutput.get(v.pane);
      // 0.53 reports stacked prompts: no quiet-pane sweep for a box behind `working` (v6 F4).
      const quiet = !trustHost() && (v.busy || v.state === "working") && (at == null || now - at >= quietMs);
      if (waits || quiet) out.add(v.pane);
    }
    return [...out];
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
        // A plain question notifies when its Inbox item appears (below), not on the state change.
        const quiet = v.state === "needs-you" && isPlainQuestion(v.needsInput) && !v.confirm;
        if ((v.state === "needs-you" || v.state === "failed") && !focused(v) && !quiet) {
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
        // A plain question reaches the Inbox unanswered (viewed: after QUESTION_HOLD_MS): notify then.
        if (it.kind === "question" && isPlainQuestion(it.needsInput) && !prevItems.has(it.id)) {
          notify({ id: `needs-you:${it.agent}`, kind: "needs-you", agent: it.agent, title: `${it.agent} asks you`, body: it.needsInput?.question ?? "" });
          continue;
        }
        if (it.kind !== "review" || prevItems.has(it.id) || focused({ name: it.agent, pane: it.pane })) continue;
        notify({ id: it.id, kind: "review", agent: it.agent, title: "Review ready", body: it.task ? `${it.task.id} · ${it.task.title}` : "" });
      }
    }
    // Auto-send a queued prompt as soon as its agent is not clearly busy (never held forever),
    // unless its pane shows a prompt box; after a failure, wait QUEUE_RETRY_MS.
    for (const v of vs) {
      const q = queue()[v.name];
      if (!q || !host.canAct()) continue;
      // The agent asks a plain question: what was queued meanwhile is the reply. The host holds its
      // own queue while the agent needs input: send_now types it on the board's next round.
      if (q.hostId != null) {
        if (isPlainQuestion(v.needsInput) && !sentNow.has(q.hostId) && host.agentPromptSendNow) {
          sentNow.add(q.hostId);
          void sendQueuedNow(v.name).catch((e) => markFailed(v.name, q.text, message(e)));
        }
        continue;
      }
      if (v.busy || awaitingAnswer(v.name)) continue;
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

  /** Answers the agent's prompt with the exact key the CLI expects ("1", "2", "3", "y", "Escape");
   * a cursor list's answer is several keys, space-separated ("down enter"). The card and the
   * needs-you state clear at once (F8); the screen is read again for a stacked prompt. */
  async function approve(agent: string, key: string): Promise<void> {
    const pane = paneFor(agent);
    await host.paneKeys(pane, key.split(" ").filter(Boolean));
    const box = needsInput()[pane];
    if (box) answeredBox.set(pane, { at: Date.now(), json: JSON.stringify(box) });
    setNeeds(pane, null);
    markAnswered(agent);
    scheduleCheck(pane);
  }

  const trustWaiting = computed<AgentView[]>(() => liveAgentViews().filter((v) => isTrustPrompt(v.needsInput)));

  // --- prompt queue ---
  const sending = new Set<string>();
  /** Host prompt ids already sent with send_now for a plain question (never twice). */
  const sentNow = new Set<number>();

  /**
   * The agent's pane shows a box that reads keys as answers (permission, choice, question, host
   * confirm). Text typed there could pick an option ("1", "y" + Enter), so prompts wait.
   */
  function awaitingAnswer(agent: string): boolean {
    const v = views().find((x) => x.name === agent || x.id === agent);
    if (!v) return false;
    // A plain question reads a typed reply: it never holds a message back.
    if (isPlainQuestion(v.needsInput)) return !!v.confirm;
    if (v.needsInput || v.confirm) return true;
    if (v.hostState || v.name in answered()) return false;
    const ps = v.pane ? ((host.panes() as Pane[]).find((p) => p.id === v.pane)?.program_status ?? null) : null;
    return blockedOnPrompt(ps);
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
      if (isPlainQuestion(views().find((x) => x.name === agent)?.needsInput)) await answerQuestion(agent, q.text);
      else await host.agentPrompt(agent, q.text);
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

  /** Sends the host-queued (0.50) or app-queued prompt now. */
  async function sendQueuedNow(agent: string): Promise<void> {
    const q = queue()[agent];
    if (q?.hostId != null && host.agentPromptSendNow) {
      await host.agentPromptSendNow(q.hostId);
      removeQueued(agent);
      return;
    }
    await sendQueued(agent);
  }

  /** Replies to the agent's question: agent_prompt `answer` on a 0.50 host (typed at once although
   * it needs input), else typed into its pane. The question clears at once (optimistic): the agent
   * reads as working until the host reports its next state. */
  async function answerQuestion(agent: string, text: string): Promise<void> {
    if (hostQueueOn()) {
      await host.agentPrompt(nameOf(agent) ?? agent, text, undefined, { answer: true });
    } else {
      await host.paneSend(paneFor(agent), text, true);
    }
    const v = views().find((x) => x.name === agent || x.id === agent);
    if (v?.pane) setNeeds(v.pane, null);
    markAnswered(agent);
    lastOutput.set({ ...lastOutput(), ...paneStamp(v?.name ?? agent) });
    clock.set(Date.now());
  }

  /** Marks the agent's pane as just written to (it is working until output says otherwise). */
  function paneStamp(agent: string): Record<string, number> {
    const v = views().find((x) => x.name === agent);
    if (!v?.pane) return {};
    const now = Date.now();
    rawOutput.set(v.pane, now);
    return { [v.pane]: now };
  }

  /** Hides the host's needs_input for `agent` until its state changes (0.50), and its pane's
   * `blocked` program_status until that changes (older hosts): the pill clears at once (F8). */
  function markAnswered(agent: string): void {
    const a = agentById(agent);
    if (!a) return;
    const hostAsks = !!features()?.agent_state && a.state === "needs_input";
    // -1 never matches a state_since: it only hides a stale program_status.
    answered.set({ ...answered(), [a.name]: hostAsks ? promptKeyOf(a as AgentSummary) : -1 });
  }

  function clearAnswered(name: string | null): void {
    if (!name || !(name in answered())) return;
    const next = { ...answered() };
    delete next[name];
    answered.set(next);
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

  const agentById = (ref: string) => (host.agents() as AgentSummary[]).find((a) => a.id === ref || a.name === ref) ?? null;
  const idOf = (ref: string) => agentById(ref)?.id ?? null;
  const nameOf = (ref: string) => agentById(ref)?.name ?? null;

  // --- 0.50 host prompt queue ---
  let queueReading = false;
  let queueAgain = false;

  /** Mirrors the host's queue into `queue` (one chip per agent: its first waiting prompt). Local
   * (volatile) entries from before the host was known stay. */
  async function refreshHostQueue(): Promise<void> {
    if (!host.agentPromptList) return;
    if (queueReading) {
      queueAgain = true;
      return;
    }
    queueReading = true;
    try {
      const list = await host.agentPromptList();
      const next: Record<string, QueuedPrompt> = {};
      for (const [k, q] of Object.entries(queue())) if (q.hostId == null) next[k] = q;
      for (const p of list.prompts) {
        // An answer is typed on the board's next round: never a "sends when free" chip.
        if (p.status !== "queued" || p.answer) continue;
        const name = p.name || nameOf(p.agent) || p.agent;
        if (next[name]?.hostId != null) continue;
        const prev = queue()[name];
        next[name] = { agent: name, text: p.body, at: prev?.hostId === p.id ? prev.at : Date.now(), volatile: false, hostId: p.id, position: p.position };
      }
      queue.set(next);
    } catch (e) {
      host.fail(e);
    } finally {
      queueReading = false;
      if (queueAgain) {
        queueAgain = false;
        void refreshHostQueue();
      }
    }
  }

  /** Sets the chip from an agent_prompt reply; false when it was delivered, not queued. */
  function queuedFromReply(agent: string, text: string, r: unknown): boolean {
    const o = (r && typeof r === "object" ? r : {}) as { queued?: boolean; queued_id?: number | null; position?: number | null };
    if (!o.queued) return false;
    queue.set({ ...queue(), [agent]: { agent, text, at: Date.now(), volatile: false, hostId: o.queued_id ?? null, position: o.position ?? null } });
    return true;
  }

  // --- 0.50 host transcript ---
  const txWatchers = new Map<string, number>();
  const txFetching = new Set<string>();
  const txAgain = new Set<string>();
  /** Pane reads kept while a host transcript has no events yet, by agent id: stopped at the first. */
  const txPaneUntilItems = new Map<string, () => void>();

  /** Agents whose host transcript was reset: refetched from the start, the old items shown until
   * the whole new transcript is in (clearing them blanked the Conversation for a frame and it
   * jumped to the top: send-scroll-jump). */
  const txRefetch = new Set<string>();
  function resetTx(id: string): void {
    const cur = hostTx()[id];
    if (cur) {
      txRefetch.add(id);
      hostTx.set({ ...hostTx(), [id]: { ...cur, cursor: null } });
    }
  }

  /** Fetches `id`'s transcript from its cursor until the host has no more. */
  async function fetchTranscript(id: string): Promise<void> {
    if (!host.agentTranscript) return;
    if (txFetching.has(id)) {
      txAgain.add(id);
      return;
    }
    txFetching.add(id);
    /** A refetch after a reset: the pages so far (set once the host has no more). */
    let fresh: { items: TranscriptItem[]; cursor: string | null } | null = txRefetch.delete(id) ? { items: [], cursor: null } : null;
    try {
      for (let page = 0; page < 50; page++) {
        const cur = hostTx()[id] ?? { items: [], cursor: null, supported: true };
        const from = fresh ? fresh.items : cur.items;
        const r = await host.agentTranscript(id, fresh ? fresh.cursor : cur.cursor);
        // Reset while this page was on its way: the refetch that follows (txAgain) replaces it.
        if (!fresh && txRefetch.has(id)) break;
        const base = r.reset ? [] : from;
        let items = transcriptItemsOf(r.events ?? [], [...base]);
        if (items.length > MAX_ITEMS) items = items.slice(items.length - MAX_ITEMS);
        const cursor = r.cursor || (fresh ? fresh.cursor : cur.cursor);
        if (fresh && r.more && r.supported !== false && page < 49) {
          fresh = { items, cursor };
          continue;
        }
        fresh = null;
        hostTx.set({ ...hostTx(), [id]: { items, cursor, supported: r.supported !== false } });
        if (items.length > 0) {
          const stop = txPaneUntilItems.get(id);
          txPaneUntilItems.delete(id);
          stop?.();
        }
        if (!r.more || r.supported === false) break;
      }
    } catch (e) {
      host.fail(e);
    } finally {
      txFetching.delete(id);
      if (txAgain.delete(id)) void fetchTranscript(id);
    }
  }

  // --- scrollback transcripts (no agent_transcript): 1 Hz deltas, perf C3 ---
  const sbWatchers = new Map<string, number>();
  const sbReading = new Set<string>();
  let sbTimer: ReturnType<typeof setInterval> | undefined;

  /** Reads `pane`'s scrollback: the last `sbDeltaLines` merged onto what is kept, else (first read,
   * no overlap) the last `sbLines`. */
  async function readScrollback(pane: string): Promise<void> {
    if (sbReading.has(pane) || !host.online()) return;
    sbReading.add(pane);
    try {
      const have = scrollback()[pane];
      let text: string | null = null;
      if (have !== undefined) text = mergeScrollback(have, await host.paneRead(pane, sbDeltaLines));
      if (text === null) text = await host.paneRead(pane, sbLines);
      text = lastLines(text, sbLines);
      if (sbWatchers.has(pane) && scrollback()[pane] !== text) scrollback.set({ ...scrollback(), [pane]: text });
    } catch {
      // Quiet: the next poll tries again (a pane that went away leaves with its agent).
    } finally {
      sbReading.delete(pane);
    }
  }

  /** Polls `pane`'s scrollback for `transcript` until the returned function is called. */
  function watchScrollback(pane: string): () => void {
    sbWatchers.set(pane, (sbWatchers.get(pane) ?? 0) + 1);
    void readScrollback(pane);
    sbTimer ??= setInterval(() => {
      for (const p of sbWatchers.keys()) void readScrollback(p);
    }, sbPollMs);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const n = (sbWatchers.get(pane) ?? 1) - 1;
      if (n > 0) sbWatchers.set(pane, n);
      else sbWatchers.delete(pane);
      if (sbWatchers.size === 0 && sbTimer !== undefined) {
        clearInterval(sbTimer);
        sbTimer = undefined;
      }
    };
  }

  // --- 0.50 activity line of unwatched agents ---
  /** Cursor after the last page read, per agent id. */
  const actCursor = new Map<string, string>();
  /** When each agent's transcript was last read for its line (epoch ms). */
  const actAt = new Map<string, number>();
  /** Agents with new transcript since the last read (agent.transcript events). */
  const actDirty = new Set<string>();
  const actFetching = new Set<string>();

  /** Reads the new transcript of working agents nobody watches (their first read, or after an
   * agent.transcript event), each at most every ACTIVITY_POLL_MS. */
  function pollActivity(now: number): void {
    if (!features()?.transcript || !host.agentTranscript || !host.online()) return;
    // 0.52 agents carry last_tool: no transcript read for the line.
    const hostLine = new Set((host.agents() as AgentSummary[]).filter((a) => "last_tool" in a).map((a) => a.id));
    for (const v of views()) {
      if (hostLine.has(v.id) || txWatchers.has(v.id) || hostTx()[v.id] || actFetching.has(v.id)) continue;
      if (!(v.busy || v.state === "working")) continue;
      if (actCursor.has(v.id) && !actDirty.has(v.id)) continue;
      if (now - (actAt.get(v.id) ?? 0) < ACTIVITY_POLL_MS) continue;
      actAt.set(v.id, now);
      actDirty.delete(v.id);
      void fetchActivity(v.id);
    }
  }

  async function fetchActivity(id: string): Promise<void> {
    if (!host.agentTranscript) return;
    actFetching.add(id);
    try {
      let line: string | null = null;
      // Only pages after an earlier read are new: a first read may hold an old interrupt.
      const resumed = !!actCursor.get(id);
      for (let page = 0; page < 50; page++) {
        const r = await host.agentTranscript(id, actCursor.get(id) ?? null);
        if (r.supported === false) {
          actCursor.set(id, "");
          break;
        }
        const items = transcriptItemsOf(r.events ?? []);
        const l = lastToolLine(items);
        if (l) line = l;
        if (resumed && interruptedIn(items)) markStopped(id);
        if (r.cursor) actCursor.set(id, r.cursor);
        if (!r.more) break;
      }
      if (line && lastTool()[id] !== line) lastTool.set({ ...lastTool(), [id]: line });
    } catch (e) {
      // A quiet line, not an error toast: the row falls back to the program's status.
      if (!/unsupported|no agent/.test(message(e))) host.fail(e);
    } finally {
      actFetching.delete(id);
    }
  }

  /** Forgets per-pane state of panes not in `live`. */
  function prunePanes(live: Set<string>): void {
    for (const m of [rawOutput, transcripts, answeredBox, quietTimers]) {
      for (const k of [...m.keys()]) {
        if (live.has(k)) continue;
        if (m === quietTimers) clearTimeout(quietTimers.get(k));
        m.delete(k);
      }
    }
    const keep = <T,>(r: Record<string, T>): Record<string, T> | null => {
      const stale = Object.keys(r).filter((k) => !live.has(k));
      if (stale.length === 0) return null;
      const next = { ...r };
      for (const k of stale) delete next[k];
      return next;
    };
    batch(() => {
      const lo = keep(lastOutput());
      if (lo) lastOutput.set(lo);
      const sb = keep(scrollback());
      if (sb) scrollback.set(sb);
      const ni = keep(needsInput());
      if (ni) needsInput.set(ni);
    });
  }

  return {
    /** Entry counts of the model's caches and timers (the soak diagnostics, diag.ts): numbers that
     * must stay flat while the team does. */
    diagSizes(): Record<string, number> {
      const n = (r: Record<string, unknown>) => Object.keys(r).length;
      let txItems = 0;
      for (const t of Object.values(hostTx())) txItems += t.items.length;
      let sbChars = 0;
      for (const t of Object.values(scrollback())) sbChars += t.length;
      return {
        "model.rawOutput": rawOutput.size,
        "model.transcripts": transcripts.size,
        "model.hostTx": n(hostTx()),
        "model.hostTxItems": txItems,
        "model.scrollback": n(scrollback()),
        "model.scrollbackChars": sbChars,
        "model.lastOutput": n(lastOutput()),
        "model.needsInput": n(needsInput()),
        "model.firstSeen": n(firstSeen()),
        "model.questionSeen": questionSeen.size,
        "model.quietTimers": quietTimers.size,
        "model.answeredBox": answeredBox.size,
        "model.stops": n(stops()),
        "model.txWatchers": txWatchers.size,
        "model.sbWatchers": sbWatchers.size,
        "model.actCursor": actCursor.size,
        "model.prevViews": prevViews.size,
      };
    },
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
    setLeaseRequests: (reqs: LeaseRequest[]) => ownLeaseRequests.set(reqs),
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
      if (v && features()?.transcript) {
        const t = hostTx()[v.id];
        if (!t) return [];
        if (t.supported && (t.items.length > 0 || !v.pane)) return t.items;
        // supported: false (opencode, gemini), or a host transcript with no events yet (a pi agent
        // that has not had a turn): the pane's scrollback, as on older hosts, so a pane with output
        // never reads "nothing in the scrollback".
      }
      if (!v?.pane) return [];
      // The model's own 1 Hz read; else what another watcher (a terminal view) polled.
      const text = scrollback()[v.pane] ?? host.paneText()[v.pane];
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
      if (!v) return () => undefined;
      if (!features()?.transcript || !host.agentTranscript) return v.pane ? watchScrollback(v.pane) : () => undefined;
      // 0.50: fetch from the host; agent.transcript events fetch the rest. A harness the host
      // cannot read falls back to polling the pane.
      const id = v.id;
      txWatchers.set(id, (txWatchers.get(id) ?? 0) + 1);
      let stopped = false;
      let stopPane: (() => void) | null = null;
      void fetchTranscript(id).then(() => {
        const t = hostTx()[id];
        if (stopped || !t || !v.pane) return;
        if (t.supported === false) stopPane = watchScrollback(v.pane);
        else if (t.items.length === 0) {
          // No events yet: show the pane until the first ones arrive, then stop reading it.
          const stop = watchScrollback(v.pane);
          stopPane = stop;
          txPaneUntilItems.set(id, () => {
            if (stopPane === stop) stopPane = null;
            stop();
          });
        }
      });
      return () => {
        if (stopped) return;
        stopped = true;
        txPaneUntilItems.delete(id);
        const n = (txWatchers.get(id) ?? 1) - 1;
        if (n > 0) txWatchers.set(id, n);
        else txWatchers.delete(id);
        stopPane?.();
      };
    },

    // prompt queue
    queuePrompt,
    /** Edits the agent's queued prompt (no-op when none). On a 0.50 host: cancel + queue again. */
    async editQueued(agent: string, text: string): Promise<void> {
      const q = queue()[agent];
      if (!q) return;
      if (q.hostId == null || !host.agentPromptCancel) {
        queuePrompt(agent, text);
        return;
      }
      await host.agentPromptCancel(q.hostId);
      const r = await host.agentPrompt(agent, text, undefined, { queue: true });
      if (!queuedFromReply(agent, text, r)) removeQueued(agent);
    },
    /** Drops the agent's queued prompt (0.50: cancels it on the host). */
    async removeQueued(agent: string): Promise<void> {
      const q = queue()[agent];
      removeQueued(agent);
      if (q?.hostId != null && host.agentPromptCancel) await host.agentPromptCancel(q.hostId);
    },
    /** Sends the queued prompt now, whatever the agent is doing, unless its pane shows a prompt box
     * (0.50: agent_prompt_send_now; the host delivers it first in line). */
    sendQueuedNow,

    // actions
    /**
     * Sends `text` to the agent: at once when it is free, else queued (one chip per agent). It is
     * queued while the agent works or while its pane shows a prompt box (never typed into the box);
     * the chip auto-sends once the agent is idle again.
     */
    async prompt(agent: string, text: string): Promise<"sent" | "queued"> {
      const v = views().find((x) => x.name === agent || x.id === agent);
      const name = v?.name ?? agent;
      // The agent asks a plain question and waits for exactly this reply: sent now, never queued.
      if (v && isPlainQuestion(v.needsInput) && !v.confirm) {
        await answerQuestion(name, text);
        return "sent";
      }
      // Queued only while clearly busy (program_status) or a prompt box is up; otherwise sent now,
      // and a failure rejects (the composer shows it and keeps the text). The host queues too.
      if (v && hostQueueOn()) {
        // 0.50: the host queues it while the agent works or needs input, and delivers it later.
        const r = await host.agentPrompt(name, text);
        if (queuedFromReply(name, text, r)) return "queued";
        lastOutput.set({ ...lastOutput(), ...paneStamp(name) });
        clock.set(Date.now());
        return "sent";
      }
      if (v && (v.busy || queue()[name] || awaitingAnswer(name))) {
        queuePrompt(name, text);
        return "queued";
      }
      await host.agentPrompt(name, text);
      lastOutput.set({ ...lastOutput(), ...paneStamp(name) });
      clock.set(Date.now());
      return "sent";
    },
    /** Answers the agent's prompt with the exact key the CLI expects ("1", "2", "3", "y", "Escape");
     * a cursor list's answer is several keys, space-separated ("down enter"). */
    approve,
    /** Agents of this project waiting on Claude Code's "Trust this folder?" dialog (the board's
     * banner: "N agents wait for a trust prompt · Trust all"). */
    trustWaiting,
    /**
     * Trusts the folder for every agent on the trust dialog: each gets its own dialog's trust key
     * (numbered `1` or a cursor list's `down enter`). Returns the agents answered and the failures;
     * one failure does not stop the others.
     */
    async trustAll(): Promise<{ trusted: string[]; failed: { agent: string; error: string }[] }> {
      const trusted: string[] = [];
      const failed: { agent: string; error: string }[] = [];
      for (const v of trustWaiting()) {
        const key = trustKeys(v.needsInput).trust;
        if (!key) {
          failed.push({ agent: v.name, error: "the trust dialog shows no Yes row: answer it in the Terminal" });
          continue;
        }
        try {
          await approve(v.name, key);
          trusted.push(v.name);
        } catch (e) {
          failed.push({ agent: v.name, error: message(e) });
        }
      }
      return { trusted, failed };
    },
    /** Answers the agent's free-form question: agent_prompt `answer` on a 0.50 host (delivered
     * while it needs input), else typed into its pane. */
    answer: answerQuestion,
    /** Types into the agent's pane (the Terminal tab, a free-text answer). */
    async typeToPane(agent: string, text: string, enter = true): Promise<void> {
      await host.paneSend(paneFor(agent), text, enter);
    },
    /** Stop (esc): interrupts the agent's turn. The Stop button reads "Stopping…" until the pane or
     * the transcript shows the interrupt; the agent then reads idle until the host's next state
     * (the host keeps `working` for 20 s+ after an interrupt). */
    async stopAgent(agent: string): Promise<void> {
      const v = views().find((x) => x.name === agent || x.id === agent);
      const a = agentById(agent);
      if (a && v?.busy) {
        const pane = paneOfAgent(a, host.panes(), host.projectRoot?.(), host.paneSession?.());
        const mark = { key: stopKeyOf(a, pane, !!features()?.agent_state), at: Date.now(), txFrom: hostTx()[a.id]?.items.length ?? 0, quiet: 0, stopped: false };
        stops.set({ ...stops(), [a.name]: mark });
      }
      try {
        if (features()?.interrupt && host.agentInterrupt) {
          await host.agentInterrupt(v?.name ?? agent, v?.pane ?? undefined);
          return;
        }
        await host.paneKeys(paneFor(agent), ["Escape"]);
      } catch (e) {
        if (a && a.name in stops()) {
          const next = { ...stops() };
          delete next[a.name];
          stops.set(next);
        }
        throw e;
      }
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
    /** Parses every agent pane once (after a snapshot), and drops what the model keeps for panes
     * that are gone (a team restart gives every agent a new pane: without this each restart left
     * the old panes' scrollback and transcript caches behind until a disconnect). */
    checkAll(): void {
      prunePanes(new Set(host.panes().map((p) => p.id)));
      for (const p of agentPaneIds()) scheduleCheck(p, 0);
      if (hostQueueOn()) void refreshHostQueue();
      for (const id of txWatchers.keys()) void fetchTranscript(id);
    },
    /** Re-reads the host's prompt queue (0.50; no-op otherwise). */
    refreshHostQueue: () => (hostQueueOn() ? refreshHostQueue() : Promise.resolve()),
    /** Forgets everything but the queue (disconnect). */
    clearModel(): void {
      batch(() => {
        lastOutput.set({});
        scrollback.set({});
        needsInput.set({});
        firstSeen.set({});
        ownLeaseRequests.set([]);
        hostTx.set({});
        lastTool.set({});
        answered.set({});
        stops.set({});
        // The host's queue is the host's: only app-held prompts survive a disconnect.
        queue.set(Object.fromEntries(Object.entries(queue()).filter(([, q]) => q.hostId == null)));
      });
      transcripts.clear();
      rawOutput.clear();
      actCursor.clear();
      actAt.clear();
      actDirty.clear();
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

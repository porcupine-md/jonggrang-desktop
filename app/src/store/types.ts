// Typed models of what the native core (jonggrang-native `Jg`) returns.
// Field names follow the operator API (docs/design/screens.md section 0);
// unknown extra fields pass through untyped.

/** The device mode a host granted. `read-only` hides every action. */
export type Mode = "read-only" | "control" | "full";

/** A saved machine (`Jg.machines()`). */
export interface Machine {
  name: string;
  id: string;
  ticket: string;
  mode: Mode;
  added: number;
  expires?: number | null;
  /** `iroh`, `lite`, `ssh` or `local`. */
  transport: string;
  /** `jonggrang` (tunnel dir), `app` (lite, ssh, local) or `builtin` (the unsaved "This computer"). */
  store?: string;
  lite_fallback?: string[];
  /** How it is reached (`iroh`, `lite`, `ssh`, `local`); older cores leave it out (read `transport`). */
  kind?: MachineKind;
  /** The ssh target (`user@host[:port]` or a ~/.ssh/config alias); null otherwise. */
  target?: string | null;
  /** The remote candi session in scope (ssh/local), once the core stores one. */
  session?: string | null;
}

export type MachineKind = "iroh" | "lite" | "ssh" | "local";

/** An ssh machine saved in jonggrang on this computer (`jonggrang machine list --json`), to suggest. */
export interface SavedSshMachine {
  id: string;
  label?: string | null;
  target: string;
  session?: string | null;
  enabled?: boolean;
}

/** What `jonggrang machine install <target> --json` did (0.53: installs or updates jonggrang on an
 * ssh host with this computer's jonggrang). `installed` false: it was already up to date. */
export interface MachineInstall {
  target: string;
  installed: boolean;
  version?: string | null;
  path?: string | null;
  /** The version found before, or null. */
  was?: string | null;
  /** `local` (this binary copied) or `release` (downloaded); null when nothing was copied. */
  source?: string | null;
  platform?: string | null;
}

/** A scanned `jonggrang://pair` URI, before pairing. */
export interface PairOffer {
  name: string | null;
  host_id: string;
  transport: "iroh" | "lite";
  addrs: string[];
  mode: Mode | null;
  expires: number | null;
  expired: boolean;
}

export type ConnStateName =
  | "idle"
  | "connecting"
  | "online"
  | "offline"
  | "revoked"
  | "not_paired"
  | "mode_too_low"
  | "incompatible"
  | "stopped";

/** The connection (`Jg.connState()`): the bridge's ConnState plus the machine. */
export interface ConnState {
  state: ConnStateName;
  machine: string | null;
  project: string | null;
  attempt?: number;
  retry_in_ms?: number;
  reason?: string;
  transport?: "iroh" | "lite" | "ssh" | "local" | "mock";
  mode?: Mode;
  required?: Mode | null;
  granted?: Mode | null;
}

export interface Project {
  name: string;
  path: string;
  running: boolean;
  status?: string | null;
  session?: string | null;
  workspace?: string | null;
  last_used?: number | null;
  last_session?: string | null;
}

export interface ProjectList {
  session?: string | null;
  projects: Project[];
}

export interface Session {
  name: string;
  running: boolean;
  default: boolean;
}

export interface SessionList {
  scope?: string | null;
  sessions: Session[];
}

export type TaskStatus =
  | "queued"
  | "claimed"
  | "running"
  | "waiting"
  | "review"
  | "approval"
  | "blocked"
  | "done"
  | "cancelled"
  | (string & {});

export interface TaskSummary {
  id: string;
  title: string;
  status?: TaskStatus | null;
  assignee?: string | null;
  deps?: string[] | null;
  /** 0.52 team_status: unix seconds of the newest claim (null: never claimed). */
  claimed_at?: number | null;
  /** 0.52 team_status: the commit its last passed gate made. */
  commit?: string | null;
  // 0.52 team_status also has `files` (how many files it touched, a number); left untyped: older
  // fixtures put a path list there. Read it with a typeof check.
  [extra: string]: unknown;
}

export interface TaskDetail extends TaskSummary {
  goal?: string | null;
  paths?: string[] | null;
  accept?: string | null;
  role?: string | null;
  note?: string | null;
  /** 0.52: the commit its last passed gate made. */
  commit?: string | null;
  /** 0.52: the last gate run (null when task_done never ran it). */
  gate?: HostGate | null;
}

export interface Agent {
  id: string;
  name: string;
  role?: string | null;
  /** Harness: claude, pi, codex, ... */
  kind?: string | null;
  status?: string | null;
  /** 0..1 */
  context_used?: number | null;
  [extra: string]: unknown;
}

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

/** team_status agent as the 0.48 SDK types it (`AgentSummary`): `Agent` plus
 * the fields it passes through untyped. Same shape as screens/inbox/model.ts. */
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
  /** 0.50: `working`, `needs_input`, `idle`, `blocked` or `failed`, from the harness hooks
   * (null before any report, absent on older hosts). */
  state?: string | null;
  /** 0.50: Unix seconds it entered `state`. */
  state_since?: number | null;
  /** 0.50: while `state` is `needs_input`, the question and its answer keys. */
  needs_input?: HostNeedsInput | null;
  /** 0.50: context tokens used; null when unknown. */
  context_tokens?: number | null;
  /** 0.50: tokens that count as 100 % context; null when unknown (0.52: follows the live model). */
  context_budget?: number | null;
  /** 0.52: the latest tool call from the hooks (null before any; absent on older hosts). */
  last_tool?: HostLastTool | null;
  /** 0.52: the model it was started with (`model` is then the live one, following `/model`). */
  launch_model?: string | null;
  /** 0.52: Claude Code's `default`, `acceptEdits`, `plan`, `bypassPermissions` …; null when the
   * harness reports none. */
  permission_mode?: string | null;
}

/** 0.52 `last_tool`: an agent's latest tool call. */
export interface HostLastTool {
  name: string;
  input_summary?: string | null;
  /** Unix seconds. */
  at?: number | null;
  added?: number | null;
  removed?: number | null;
}

/** 0.52 `lease_requests` entry (an agent asks the task leasing `path` to release it). */
export interface HostLeaseRequest {
  id: number;
  path?: string | null;
  reason?: string | null;
  from_task?: string | null;
  from_agent?: string | null;
  to_task?: string | null;
  to_agent?: string | null;
  glob?: string | null;
  at?: number | string | null;
}

/** 0.52 task_get `gate`: the last gate run. */
export interface HostGate {
  passed: boolean;
  /** Unix seconds. */
  at?: number | null;
  summary?: string | null;
}

/** What a 0.50 agent waits on (`AgentSummary.needs_input`). */
export interface HostNeedsInput {
  /** The question or permission prompt (redacted). */
  text?: string | null;
  /** Keys that answer a permission prompt ("1"/"2"/"3", "y"/"n"); empty for a free-form question. */
  answer_keys?: string[];
  /** 0.51: `permission`, `question` or `trust_folder`; a plain end-of-turn question has none. */
  kind?: string | null;
  /** 0.51: the tool the prompt is about (`Bash`, `ExitPlanMode`, `AskUserQuestion` …). */
  tool?: string | null;
  /** 0.51: what the tool acts on (the command's first line, a path). */
  target?: string | null;
  /** 0.51: the answers with their row text (`options_source` pane) or the harness's usual keys. */
  options?: { key: string; label?: string }[];
  /** 0.51: a startup dialog (`trust`, `bypass`, `mcp`). */
  dialog?: string | null;
  /** 0.52: `pane` (options are the prompt's rows) or `fallback` (the harness's usual keys). */
  options_source?: string | null;
  /** 0.52: how many stacked permission prompts wait (parallel tool calls); absent when unknown. */
  pending?: number | null;
}

/** Which 0.50 agent tools the host offers (`Jg.agentFeatures()`, from tools/list); all false on 0.49. */
export interface AgentFeatures {
  transcript: boolean;
  agent_state: boolean;
  prompt_queue: boolean;
  interrupt: boolean;
  harness_status: boolean;
  /** 0.51: pane_list {all_sessions} lists every candi session in scope; pane calls take qualified ids. */
  pane_sessions?: boolean;
  /** 0.53: the interactive terminal (pane_open_shell / pane_write / pane_resize). */
  shell?: boolean;
  /** 0.53: the `ping` tool (the latency check; older hosts time host_info). */
  ping?: boolean;
  /** 0.53: structured error codes, and agent state the app trusts as is: idle within seconds of an
   * interrupt, working while a tool call is in flight, stacked prompts as `needs_input.pending`. */
  v053?: boolean;
}

/** `pane_open_shell`'s reply (0.53): the shell pane this connection opened and owns. */
export interface OpenedShell {
  pane: string;
  /** `<session>/<pane>`: the id the other pane calls take. */
  qualified_id?: string | null;
  session?: string | null;
  tab?: string | null;
  cwd?: string | null;
  /** 0.54: the name it was opened with (null without one). */
  name?: string | null;
  owned?: boolean;
}

/** The latency check (native `ping`): a 0.53 host's `ping`, else a timed host_info. */
export interface HostPing {
  rtt_ms: number;
  server_time_ms?: number | null;
  version?: string | null;
  /** `ping` or `host_info`. */
  via?: string | null;
}

/** One `agent_transcript` event (0.50). */
export interface HostTranscriptEvent {
  id: string;
  ts?: string | null;
  kind: "user" | "assistant" | "tool_use" | "tool_result" | "permission_request" | "system" | (string & {});
  text: string;
  truncated?: boolean;
  /** tool_use: the tool. */
  name?: string | null;
  /** tool_use: its input, summarised. */
  input_summary?: string | null;
  /** tool_result: it succeeded. */
  ok?: boolean | null;
  /** tool_result: its output, summarised. */
  summary?: string | null;
}

/** `agent_transcript` (0.50): one page, oldest first. Pass `cursor` back as `after`. */
export interface TranscriptPage {
  agent: string;
  name?: string | null;
  harness?: string | null;
  /** false: the harness keeps no log the host reads (parse the pane). */
  supported: boolean;
  events: HostTranscriptEvent[];
  cursor: string;
  last_id?: string | null;
  more?: boolean;
  /** The log was rewritten: this page restarted from its start. */
  reset?: boolean;
}

/** One prompt in the host's queue (`agent_prompt_list`, 0.50). */
export interface HostPrompt {
  id: number;
  agent: string;
  name?: string | null;
  sender: string;
  body: string;
  answer?: boolean;
  now?: boolean;
  interrupt?: boolean;
  /** queued, delivering, delivered, cancelled, dropped. */
  status: string;
  /** 1-based place in the queue (0 once it left). */
  position: number;
}

export interface HostPromptList {
  project?: string;
  prompts: HostPrompt[];
}

/** `agent_prompt` options (0.50 hosts only; leave both unset for 0.49). */
export interface AgentPromptOptions {
  /** Hold it in the host's queue (unset: the host queues while the agent works or needs input). */
  queue?: boolean;
  /** It answers the agent's question. */
  answer?: boolean;
}

/** `agent_prompt`'s reply (0.50 adds the queue fields). */
export interface PromptResult {
  pane_id?: string;
  prompted?: boolean;
  via?: string | null;
  queued?: boolean;
  queued_id?: number | null;
  position?: number | null;
  [extra: string]: unknown;
}

/** One harness on the host (`harness_status`, 0.50). */
export interface HarnessInfo {
  harness: string;
  installed: boolean;
  path?: string | null;
  version?: string | null;
  /** true, false or "unknown". */
  logged_in: boolean | "unknown";
  /** 0.54: what decided `logged_in`: `credential_file`, `env`, `none` or `unknown` (absent on an
   * older host). Only where the login was found, never a value. */
  logged_in_source?: "credential_file" | "env" | "none" | "unknown" | (string & {}) | null;
  /** What decided `logged_in`, for people (a path or variable name). */
  how?: string | null;
  /** agent_transcript can read its log. */
  transcript?: boolean;
}

export interface HarnessList {
  harnesses: HarnessInfo[];
}

export interface Lease {
  glob: string;
  holder?: string | null;
  task?: string | null;
}

/** `team_status`: one project's board. */
export interface Board {
  project?: string | null;
  tasks: TaskSummary[];
  agents: Agent[];
  leases: Lease[];
  approvals: unknown[];
  [extra: string]: unknown;
}

export interface Workspace {
  id: string;
  number?: number | null;
  label?: string | null;
  focused: boolean;
  tabs?: number | null;
  panes?: number | null;
  project?: string | null;
}

export interface Tab {
  id: string;
  workspace?: string | null;
  label?: string | null;
  focused: boolean;
  panes?: number | null;
}

export interface PaneAgent {
  name?: string;
  role?: string;
  status?: string;
  project?: string;
}

export interface Pane {
  /** The id pane calls take. The store keys panes by `qualified_id` when the host sends one (0.51),
   * so this is `<session>/<pane>` there: bare ids repeat across candi sessions. */
  id: string;
  /** 0.51: the candi session the pane lives in. */
  session?: string | null;
  /** 0.51: `<session>/<pane>`, unique on the host. */
  qualified_id?: string | null;
  workspace?: string | null;
  tab?: string | null;
  /** 0.54: the name the pane was opened with (`pane_open_shell` / `pane_split` / `tab_create`
   * `name`), null without one. */
  name?: string | null;
  title?: string | null;
  cwd?: string | null;
  focused: boolean;
  /** agent, board, shell */
  kind?: string | null;
  project?: string | null;
  agent?: PaneAgent | null;
  /** 0.48: what the pane's program says (OSC 7501, agent status or foreground process). */
  program_status?: ProgramStatus | null;
  /** 0.48: finished or done/error and nobody looked yet; `markSeen` clears it. */
  unseen?: boolean;
  /** 0.48: the foreground program other than the shell. */
  process?: PaneProcess | null;
}

/** `pane_list`'s program_status (0.48). */
export interface ProgramStatus {
  /** idle, working, blocked, done, error or unknown. */
  state: string;
  seen: boolean;
  /** osc7501, agent or process. */
  source: string;
  /** permission, question or auth (blocked). */
  kind?: string | null;
  msg?: string | null;
  /** 0..100 */
  progress?: number | null;
  app?: string | null;
}

export interface PaneProcess {
  pid: number;
  name: string;
  cmdline: string;
}

export type CandiAction = "created" | "closed" | "focused" | "renamed" | (string & {});

/** One decoded event (the bridge's `Event`, tagged by `type`). */
export type JgEvent =
  | { type: "workspace"; action: CandiAction; workspace?: string | null; project?: string | null }
  | { type: "tab"; action: CandiAction; tab?: string | null; workspace?: string | null; project?: string | null }
  | {
      type: "pane";
      action: CandiAction;
      pane?: string | null;
      tab?: string | null;
      workspace?: string | null;
      project?: string | null;
    }
  | {
      type: "agent_status";
      pane?: string | null;
      tab?: string | null;
      workspace?: string | null;
      project?: string | null;
      status?: string | null;
      from?: string | null;
    }
  | { type: "output_matched"; pane?: string | null; workspace?: string | null; project?: string | null }
  | {
      /** 0.48: pane.program_status_changed, pane.title, pane.cwd, pane.process, pane.output. */
      type: "pane_change";
      what: "program_status_changed" | "title" | "cwd" | "process" | "output" | (string & {});
      pane?: string | null;
      tab?: string | null;
      workspace?: string | null;
      project?: string | null;
      raw?: Record<string, unknown>;
    }
  | { type: "layout"; tab?: string | null; workspace?: string | null; project?: string | null; raw?: Record<string, unknown> }
  | {
      /** 0.48: host.notify, host.seen, host.confirm_pending, host.confirm_resolved. */
      type: "host";
      what: "notify" | "seen" | "confirm_pending" | "confirm_resolved" | (string & {});
      raw?: Record<string, unknown>;
    }
  | {
      type: "ledger";
      family: "task" | "review" | "agent" | "lease" | "operator";
      action: string;
      kind: string;
      project?: string | null;
      seq?: number | null;
      at?: string | null;
      task?: string | null;
      agent?: string | null;
      data?: unknown;
      /** 0.48: data.delta, the state the write left behind. */
      delta?: LedgerDelta | null;
    }
  | {
      /** 0.50 agent.state: patch the agent (state, state_since, needs_input); no re-fetch. */
      type: "agent_state";
      agent?: string | null;
      project?: string | null;
      seq?: number | null;
      state?: string | null;
      from?: string | null;
      since?: number | null;
      needs_input?: HostNeedsInput | null;
      delta?: LedgerDelta | null;
      raw?: unknown;
    }
  | {
      /** 0.50 agent.prompt: the host's prompt queue changed (re-read agent_prompt_list). */
      type: "agent_prompt";
      agent?: string | null;
      project?: string | null;
      id?: number | null;
      status?: string | null;
      position?: number | null;
      raw?: unknown;
    }
  | {
      /** 0.50 agent.transcript: the transcript grew (`reset`: rewritten); fetch from the last cursor. */
      type: "agent_transcript";
      agent?: string | null;
      project?: string | null;
      harness?: string | null;
      cursor?: string | null;
      from?: string | null;
      reset?: boolean;
    }
  | { type: "unknown"; kind: string; raw?: unknown };

/** One `events_wait` answer. Empty `events` without `reset` is a timeout. */
export interface EventBatch {
  cursor: string;
  reset: boolean;
  events: JgEvent[];
}

/** `task_add` arguments. */
export interface TaskAddInput {
  title: string;
  goal?: string;
  paths?: string[];
  deps?: string[];
  accept?: string;
  id?: string;
  role?: string;
  agent?: string;
  [extra: string]: unknown;
}

/** `agent_add` arguments. */
export interface AgentAddInput {
  role?: string;
  harness?: string;
  name?: string;
  model?: string;
  effort?: string;
  [extra: string]: unknown;
}

export type ZoomMode = "toggle" | "on" | "off";
export type LayoutPreset = "rows" | "columns" | "grid" | "main-top" | "main-left";
export type BoardPlacement = "right" | "bottom" | "none";

/** 0.48 ledger delta (`data.delta`): `task: null` means deleted. */
export interface LedgerDelta {
  task?: { id: string; title: string; status?: string | null; assignee?: string | null; role?: string | null; paths: string[]; deps: string[]; updated_at?: string | null } | null;
  leases?: { glob: string; holder?: string | null; acquired_at?: string | null }[] | null;
  agent?: { id: string; name: string; role?: string | null; kind?: string | null; status?: string | null; pane_id?: string | null; context_used?: number | null; last_seen?: number | null } | null;
}

// --- 0.48: pane stream ---

export interface PaneCursor {
  x: number;
  y: number;
  visible: boolean;
  shape?: number;
}

/** One event of a live pane watch (`Backend.paneStream`). */
export type PaneStreamEvent =
  | {
      /** First: render at this size. `screen` and `scrollback` are ANSI rows joined by `\n`. */
      type: "snapshot";
      cols: number;
      rows: number;
      alternate_screen?: boolean;
      cursor?: PaneCursor | null;
      scrollback: string;
      screen: string;
      title?: string | null;
    }
  /** Raw output (VT sequences) right after the snapshot. */
  | { type: "data"; text: string }
  | { type: "resize"; cols: number; rows: number }
  /** Last events: the pane is gone / this viewer fell behind (watch again) / the stream ended. */
  | { type: "exit" }
  | { type: "lagged" }
  | { type: "end" }
  /** Last event; `unsupported: …` from a host before 0.48 (poll paneReadAnsi). */
  | { type: "error"; message: string };

export interface PaneReadOptions {
  lines?: number;
  /** Lines back from the end: pages through history. */
  offset?: number;
  screen?: boolean;
  /** Keep colours as ANSI escapes. */
  ansi?: boolean;
}

/** `pane_keys` names (`Jg.keyNames()`). */
export interface KeyNames {
  names: string[];
  modifiers: string[];
}

export interface MarkSeenInput {
  pane?: string;
  workspace?: string;
  all?: boolean;
  notifications?: boolean;
}

// --- 0.48: layout ---

export interface LayoutNode {
  /** split or pane */
  type: "split" | "pane" | (string & {});
  pane?: string | null;
  /** right (side by side) or down (stacked). */
  direction?: "right" | "down" | (string & {}) | null;
  /** First child's share, 0.1..0.9. */
  ratio?: number | null;
  children?: LayoutNode[];
}

export interface LayoutInfo {
  tab: string;
  workspace?: string | null;
  label?: string | null;
  focused_pane?: string | null;
  zoomed?: string | null;
  panes: string[];
  root: LayoutNode;
  preset?: { preset?: string | null; board?: string | null; [extra: string]: unknown } | null;
}

// --- 0.48: files and git ---

export interface FileEntry {
  path: string;
  name: string;
  type: "file" | "dir" | "symlink" | (string & {});
  size?: number | null;
  mtime?: number | null;
  /** git's two-letter status (" M", "??"). */
  git?: string | null;
  git_changed?: boolean;
}

export interface FileList {
  path: string;
  depth: number;
  total: number;
  offset: number;
  entries: FileEntry[];
  next_offset?: number | null;
  capped?: boolean;
}

export interface FilesListOptions {
  path?: string;
  depth?: number;
  offset?: number;
  limit?: number;
  includeHidden?: boolean;
}

export interface GrepMatch {
  path: string;
  line: number;
  text: string;
}

export interface GrepResult {
  pattern: string;
  path: string;
  matches: GrepMatch[];
  truncated: boolean;
}

export interface GrepOptions {
  path?: string;
  fixed?: boolean;
  ignoreCase?: boolean;
  max?: number;
}

export interface GitChange {
  path: string;
  /** modified, added, deleted, renamed, copied, typechange */
  status: string;
  from?: string | null;
}

export interface GitStatus {
  branch?: string | null;
  detached: boolean;
  commit?: string | null;
  upstream?: string | null;
  ahead: number;
  behind: number;
  staged: GitChange[];
  unstaged: GitChange[];
  untracked: string[];
  conflicted: string[];
}

export interface GitCommit {
  commit: string;
  short: string;
  author: string;
  date: string;
  parents: string[];
  subject: string;
}

export interface GitLog {
  offset: number;
  commits: GitCommit[];
  next_offset?: number | null;
}

export interface GitBranch {
  name: string;
  remote: boolean;
  current: boolean;
  commit?: string | null;
  upstream?: string | null;
  upstream_gone?: boolean;
  ahead: number;
  behind: number;
  date?: string | null;
  subject?: string | null;
}

export interface GitBranches {
  current?: string | null;
  branches: GitBranch[];
}

export interface GitHunk {
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  /** Each keeps its " "/"+"/"-" prefix. */
  lines: string[];
}

export interface GitDiffFile {
  path: string;
  from?: string | null;
  status: string;
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: GitHunk[];
  truncated: boolean;
}

export interface GitDiff {
  against?: string | null;
  total_files: number;
  offset: number;
  files: GitDiffFile[];
  next_offset?: number | null;
}

export type DiffAgainst = "head" | "staged" | "unstaged";

export interface GitDiffOptions {
  against?: DiffAgainst;
  path?: string;
  offset?: number;
  maxBytes?: number;
}

// --- 0.48: reviews, host, grant, pairing ---

export interface LaneStatus {
  lane: string;
  approved: boolean;
  reviewer?: string | null;
  since?: number | null;
}

export interface Approval {
  task: string;
  title: string;
  assignee?: string | null;
  commit?: string | null;
  lanes: LaneStatus[];
}

export interface ReviewerInfo {
  id: string;
  name: string;
  lane: string;
  harness?: string | null;
  status?: string | null;
  task?: string | null;
}

/** `review_list`. */
export interface ReviewQueue {
  project?: string | null;
  approvals: Approval[];
  reviewers: ReviewerInfo[];
}

/** One task as its ledger events tell it (`task_ledger`, from events_history): when it was
 * last claimed and by whom, when its gate last passed and the commit it made. Unix seconds. */
export interface TaskLedger {
  task: string;
  claimed_at?: number | null;
  /** Agent id. */
  claimed_by?: string | null;
  done_at?: number | null;
  /** Short hash. */
  commit?: string | null;
}

/** A host confirm pending now (`pending_confirms`: from `events_history`, so it
 * includes confirms that started before this app connected). */
export interface PendingConfirm {
  id: string;
  tool: string;
  why?: string | null;
  pane?: string | null;
  client?: string | null;
  /** The host's timeout, in seconds. */
  secs?: number | null;
  /** When it started (epoch ms). */
  at_ms?: number | null;
}

/** A control-mode action waiting for the user's confirm on the host: seeded from
 * `pending_confirms`, then `host.confirm_pending` adds and `host.confirm_resolved` removes. */
export interface HostConfirm {
  id: string;
  tool: string;
  why: string | null;
  pane: string | null;
  client: string | null;
  /** Epoch ms it times out, when the host said. */
  until: number | null;
}

/** `host_info`. */
export interface HostInfo {
  host: string;
  version: string;
  os: string;
  arch: string;
  uptime_secs?: number | null;
  mode?: Mode | null;
  device?: string | null;
  paired_devices: string[];
  /** 0.50: the jonggrang binary's path on the host. */
  path?: string | null;
  /** 0.50: harness summary (see `harness_status` for details). */
  harnesses?: unknown;
}

/** What a 0.48 host granted at initialize (`null` from older hosts). */
export interface Grant {
  mode: Mode;
  session?: string;
  projects?: string[];
  sessions?: string[];
  candi_call?: boolean;
  [extra: string]: unknown;
}

/** A pairing step (`Backend.pairWithProgress`). */
export type PairStep =
  | { step: "connecting" }
  | { step: "waiting_for_approval" }
  | { step: "approved" }
  | { step: "denied"; reason: string }
  | { step: "expired"; reason: string };

/** How to pair: a scanned URI, a ticket + code, or a lite address. */
export type PairRequest =
  | { uri: string; name?: string }
  | { ticket: string; code: string; name?: string }
  | { addr: string; host_id: string; code: string; name?: string };

/** A pairing in progress.
 *
 * - `done` resolves with the saved machine, or rejects with the host's error
 *   ("pairing refused: …", "pairing expired: …") or, after `cancel()`, with
 *   `Error("cancelled")` (`isPairCancelled`).
 * - `done` is always marked handled: a caller that cancels and never awaits
 *   it gets no unhandled rejection. A caller that awaits it still sees the
 *   rejection and should treat "cancelled" as a quiet outcome, not an error.
 * - After `cancel()`, `onStep` is not called again. `cancel()` is idempotent. */
export interface PairHandle {
  done: Promise<Machine>;
  cancel(): void;
}

/** `gate_log` (0.49): the end of a task's newest gate log. */
export interface GateLog {
  task: string;
  /** The log file on the host; null when 0.53 answered from the ledger (`source: "ledger"`). */
  path: string | null;
  bytes: number;
  truncated: boolean;
  text: string;
  /** 0.53: `log` (the file) or `ledger` (the ledger's copy of the last gate output, when the file is
   * gone, e.g. a gate run in another checkout); absent before 0.53. */
  source?: "log" | "ledger" | (string & {});
  /** `source: ledger` only: that run's result, where it ran (`isolated` …), how it ended, when (s). */
  passed?: boolean;
  run?: string;
  exit?: string;
  at?: number;
}

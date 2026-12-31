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
  /** `iroh` or `lite`. */
  transport: string;
  /** `jonggrang` (tunnel dir) or `app` (lite machines). */
  store?: string;
  lite_fallback?: string[];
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
  transport?: "iroh" | "lite" | "mock";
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
  [extra: string]: unknown;
}

export interface TaskDetail extends TaskSummary {
  goal?: string | null;
  paths?: string[] | null;
  accept?: string | null;
  role?: string | null;
  note?: string | null;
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
  id: string;
  workspace?: string | null;
  tab?: string | null;
  title?: string | null;
  cwd?: string | null;
  focused: boolean;
  /** agent, board, shell */
  kind?: string | null;
  project?: string | null;
  agent?: PaneAgent | null;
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

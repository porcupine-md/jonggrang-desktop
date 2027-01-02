// Status glyphs, colours and type scale from docs/design/tokens.md (§4, §6).
// Every class string is a full literal so `nsh build` can check it.

/** A colour role (tokens.md §2/§3) as a component prop. */
export type Tone = "ok" | "info" | "warn" | "error" | "review" | "accent" | "muted" | "agent" | "text" | "subtext";

export const TONE_TEXT: Record<Tone, string> = {
  ok: "text-status-ok",
  info: "text-status-info",
  warn: "text-status-warn",
  error: "text-status-error",
  review: "text-status-review",
  accent: "text-primary",
  muted: "text-muted-foreground",
  agent: "text-agent-name",
  text: "text-foreground",
  subtext: "text-subtext",
};

export const TONE_BG: Record<Tone, string> = {
  ok: "bg-status-ok",
  info: "bg-status-info",
  warn: "bg-status-warn",
  error: "bg-status-error",
  review: "bg-status-review",
  accent: "bg-primary",
  muted: "bg-muted-foreground",
  agent: "bg-agent-name",
  text: "bg-foreground",
  subtext: "bg-subtext",
};

/** 20% tint backgrounds (harness pills, soft badges). */
export const TONE_TINT: Record<Tone, string> = {
  ok: "bg-status-ok/20",
  info: "bg-status-info/20",
  warn: "bg-status-warn/20",
  error: "bg-status-error/20",
  review: "bg-status-review/20",
  accent: "bg-primary/20",
  muted: "bg-muted-foreground/20",
  agent: "bg-agent-name/20",
  text: "bg-foreground/20",
  subtext: "bg-subtext/20",
};

export const TONE_BORDER: Record<Tone, string> = {
  ok: "border-status-ok",
  info: "border-status-info",
  warn: "border-status-warn",
  error: "border-status-error",
  review: "border-status-review",
  accent: "border-primary",
  muted: "border-muted-foreground",
  agent: "border-agent-name",
  text: "border-foreground",
  subtext: "border-subtext",
};

// ---------------------------------------------------------------- type scale (§4)

export type TextSize = "2xs" | "xs" | "sm" | "base" | "lg" | "xl";

/** tokens.md §4 type scale: size (line height) in pt. */
export const TEXT_SIZE: Record<TextSize, string> = {
  "2xs": "text-[10px] leading-[14px]",
  xs: "text-[11px] leading-[16px]",
  sm: "text-[13px] leading-[18px]",
  base: "text-[15px] leading-[22px]",
  lg: "text-[17px] leading-[24px]",
  xl: "text-[20px] leading-[28px]",
};

// ---------------------------------------------------------------- agent status (§6)

/** Agent state as the shell chrome knows it. `needs-you` is candi's blocked. */
export type AgentStatus = "working" | "blocked" | "needs-you" | "done" | "error" | "idle" | "unknown";

/** Where a status is drawn: candi chrome (sidebar, pane titles), a tab badge, or the board / Inbox. */
export type StatusVariant = "chrome" | "tab" | "board";

export interface StatusSpec {
  glyph: string;
  tone: Tone;
  label: string;
  bold?: boolean;
}

/** Tab badge table. `unknown` has no badge (empty glyph). */
export const TAB_STATUS: Record<AgentStatus, StatusSpec> = {
  blocked: { glyph: "!", tone: "error", label: "blocked", bold: true },
  "needs-you": { glyph: "!", tone: "error", label: "needs you", bold: true },
  error: { glyph: "!", tone: "error", label: "error", bold: true },
  working: { glyph: "●", tone: "info", label: "working" },
  done: { glyph: "✓", tone: "ok", label: "done" },
  idle: { glyph: "○", tone: "muted", label: "idle" },
  unknown: { glyph: "", tone: "muted", label: "unknown" },
};

/** Board / Inbox table (board semantics: working is info). */
export const BOARD_STATUS: Record<AgentStatus, StatusSpec> = {
  blocked: { glyph: "●", tone: "error", label: "blocked" },
  "needs-you": { glyph: "●", tone: "error", label: "needs you" },
  error: { glyph: "✗", tone: "error", label: "failed" },
  working: { glyph: "◐", tone: "info", label: "working" },
  done: { glyph: "✔", tone: "ok", label: "done" },
  idle: { glyph: "○", tone: "muted", label: "idle" },
  unknown: { glyph: "·", tone: "muted", label: "unknown" },
};

/**
 * Kept for older callers: tokens.md §6 has one agent-status table for every
 * surface (candi's chrome colours, working in yellow, are not used), so the
 * "chrome" variant is the board table.
 */
export const CHROME_STATUS: Record<AgentStatus, StatusSpec> = BOARD_STATUS;

/** A host status string (team_status agent, pane agent or event) → the UI tables' status.
 * The one mapping for every screen: index BOARD_STATUS / TAB_STATUS / CHROME_STATUS with it. */
export function agentStatus(status?: string | null): AgentStatus {
  switch ((status ?? "").toLowerCase()) {
    case "working":
    case "running":
    case "busy":
      return "working";
    case "blocked":
    case "permission":
    case "question":
    case "waiting":
      return "blocked";
    case "needs-you":
    case "needs_you":
      return "needs-you";
    case "done":
    case "finished":
      return "done";
    case "error":
    case "failed":
      return "error";
    case "idle":
    case "stopped":
      return "idle";
    default:
      return "unknown";
  }
}

/** Precedence when two sources disagree (tokens.md §6 "one status per agent"):
 * needs-you / blocked / error 4 > working 3 > done 2 > idle 1 > unknown 0.
 * Done outranks idle: the pane's program says the turn finished (unseen work),
 * while team_status only knows the agent is not on a task. */
export const RESOLVE_PRIORITY: Record<AgentStatus, number> = {
  blocked: 4,
  "needs-you": 4,
  error: 4,
  working: 3,
  done: 2,
  idle: 1,
  unknown: 0,
};

/** What the resolver reads from a pane (structurally the store's `Pane`; src/ui
 * does not import the store). 0.48 hosts send `program_status` and `unseen`. */
export interface PaneStatusSource {
  /** candi's pane agent (status from `pane.agent_status_changed`). */
  agent?: { status?: string | null } | null;
  /** 0.48 `pane_list` program_status: OSC 7501, the agent's status or the foreground process. */
  program_status?: { state?: string | null; seen?: boolean | null; source?: string | null; kind?: string | null } | null;
  /** 0.48: finished (done / error) and nobody looked yet; `mark_seen` clears it. */
  unseen?: boolean | null;
}

/** The host's unseen flag for a pane: `unseen`, else `!program_status.seen`;
 * null on a host before 0.48 (it says nothing). */
export function paneUnseen(pane?: PaneStatusSource | null): boolean | null {
  if (!pane) return null;
  if (typeof pane.unseen === "boolean") return pane.unseen;
  const seen = pane.program_status?.seen;
  return typeof seen === "boolean" ? !seen : null;
}

/** A pane's own status, host first:
 * 1. `program_status.state` when its source is the program itself (OSC 7501) or
 *    its foreground process: the host's explicit answer beats every heuristic.
 * 2. Source `agent` (or no program_status): the pane agent's status, which the
 *    store keeps current from `pane.agent_status_changed` (the same source,
 *    fresher than the last pane_list), else `program_status.state`.
 * Then "done (unseen)": a done pane the host says was seen (`unseen` false) reads
 * idle (the agent is back at its prompt; tokens.md §6). Error stays until it
 * changes: a failure is never hidden. Hosts before 0.48 send no flag: done stays. */
export function paneStatus(pane?: PaneStatusSource | null): AgentStatus {
  if (!pane) return "unknown";
  const ps = pane.program_status;
  const host = agentStatus(ps?.state);
  const agent = agentStatus(pane.agent?.status);
  const explicit = !!ps && host !== "unknown" && (ps.source ?? "agent") !== "agent";
  let s: AgentStatus = explicit ? host : agent !== "unknown" ? agent : host;
  if (s === "done" && paneUnseen(pane) === false) s = "idle";
  return s;
}

/** The one agent status every surface shows (sidebar, board, machines page, Inbox,
 * overlays). Merges the pane's status with the team's status (team_status agent:
 * idle / working …), the more urgent one winning by RESOLVE_PRIORITY; on a tie
 * the pane wins. Pass the pane itself (preferred: `paneStatus` reads the host's
 * program_status and unseen flag) or, as before, a bare pane status string.
 * One exception: team_status "stopped" is final (the team stopped the agent, its
 * pane may still show the last program state), so it reads idle. */
export function resolveAgentStatus(pane?: PaneStatusSource | string | null, teamStatus?: string | null): AgentStatus {
  if ((teamStatus ?? "").toLowerCase() === "stopped") return "idle";
  const p = typeof pane === "object" && pane !== null ? paneStatus(pane) : agentStatus(pane);
  const team = agentStatus(teamStatus);
  return RESOLVE_PRIORITY[team] > RESOLVE_PRIORITY[p] ? team : p;
}

export const STATUS_TABLES: Record<StatusVariant, Record<AgentStatus, StatusSpec>> = {
  chrome: CHROME_STATUS,
  tab: TAB_STATUS,
  board: BOARD_STATUS,
};

/** candi status priority: blocked 4 > done 3 > working 2 > idle 1 > unknown 0. */
export const STATUS_PRIORITY: Record<AgentStatus, number> = {
  blocked: 4,
  "needs-you": 4,
  error: 4,
  done: 3,
  working: 2,
  idle: 1,
  unknown: 0,
};

/** The most urgent of several statuses (a tab's badge, a collapsed group). */
export function worstStatus(list: readonly AgentStatus[]): AgentStatus {
  let worst: AgentStatus = "unknown";
  for (const s of list) if (STATUS_PRIORITY[s] > STATUS_PRIORITY[worst]) worst = s;
  return worst;
}

// ---------------------------------------------------------------- task status (§6)

export type TaskStatus =
  | "done"
  | "running"
  | "claimed"
  | "waiting"
  | "approval"
  | "review"
  | "blocked"
  | "ready"
  | "queued"
  | "cancelled";

export const TASK_STATUS: Record<TaskStatus, StatusSpec> = {
  done: { glyph: "✔", tone: "ok", label: "done" },
  running: { glyph: "◐", tone: "info", label: "running" },
  claimed: { glyph: "●", tone: "info", label: "claimed" },
  waiting: { glyph: "◔", tone: "warn", label: "waiting" },
  approval: { glyph: "◇", tone: "review", label: "awaiting approval" },
  review: { glyph: "✖", tone: "error", label: "gate failed" },
  blocked: { glyph: "✖", tone: "error", label: "blocked" },
  ready: { glyph: "○", tone: "accent", label: "ready" },
  queued: { glyph: "○", tone: "muted", label: "queued" },
  cancelled: { glyph: "⊘", tone: "muted", label: "cancelled" },
};

// ---------------------------------------------------------------- connection status (§6)

export type ConnectionStatus = "online" | "relay" | "connecting" | "offline" | "revoked";

export const CONNECTION_STATUS: Record<ConnectionStatus, StatusSpec> = {
  online: { glyph: "●", tone: "ok", label: "online" },
  relay: { glyph: "◐", tone: "ok", label: "relay" },
  connecting: { glyph: "◌", tone: "info", label: "connecting" },
  offline: { glyph: "○", tone: "muted", label: "offline" },
  revoked: { glyph: "✖", tone: "error", label: "revoked" },
};

// ---------------------------------------------------------------- hint bar modes (§6)

export type Mode = "NORMAL" | "PREFIX" | "NAVIGATE" | "RESIZE" | "COPY" | "POPUP" | "ERROR";

export const MODE_BG: Record<Mode, string> = {
  NORMAL: "bg-status-ok",
  PREFIX: "bg-primary",
  NAVIGATE: "bg-unread",
  RESIZE: "bg-status-review",
  COPY: "bg-status-warn",
  POPUP: "bg-overlay1",
  ERROR: "bg-status-error",
};

export interface Hint {
  key: string;
  label: string;
}

const h = (s: string): Hint => {
  const i = s.lastIndexOf(" ");
  return { key: s.slice(0, i), label: s.slice(i + 1) };
};

/** Hint bar hints per mode, verbatim from README §4.6. */
export const MODE_HINTS: Record<Mode, Hint[]> = {
  NORMAL: ["ctrl+b prefix", "ctrl+b ? keys", "ctrl+b v split", "ctrl+b w workspaces", "ctrl+b q detach", "right-click menu"].map(h),
  PREFIX: [
    "v split→", "- split↓", "x close", "z zoom", "c tab", "n/p tabs", "w ws", "hjkl focus", "g find", "r resize",
    "[ copy", "b sidebar", "P rename", "? keys", "q detach", "B blocked", "a board", "m menu", "i hide", "I unhide",
    "S sessions", "esc cancel",
  ].map(h),
  NAVIGATE: ["esc back", "↑/↓ workspace", "enter open", "? keys", "hjkl pane", "tab cycle pane"].map((s) => {
    const i = s.indexOf(" ");
    return { key: s.slice(0, i), label: s.slice(i + 1) };
  }),
  RESIZE: ["h/l width", "j/k height", "esc done"].map(h),
  COPY: ["hjkl move", "v select", "y copy", "/ search", "q exit"].map(h),
  POPUP: ["esc close"].map(h),
  ERROR: [],
};

// ---------------------------------------------------------------- context meter (§6)

/** Board CONTEXT_WARN: context above this is `error`. */
export const CONTEXT_WARN = 0.85;

export function contextTone(used: number): Tone {
  if (used > CONTEXT_WARN) return "error";
  if (used >= 0.6) return "warn";
  return "ok";
}

/** Harness pill hues in `status_hues()` order. */
const HARNESS_HUES: Tone[] = ["info", "review", "agent", "ok", "warn"];
const KNOWN_HARNESSES = ["claude", "pi", "codex"];

export function harnessTone(harness: string): Tone {
  let i = KNOWN_HARNESSES.indexOf(harness);
  if (i < 0) {
    i = 0;
    for (const c of harness) i = (i * 31 + c.charCodeAt(0)) >>> 0;
  }
  return HARNESS_HUES[i % HARNESS_HUES.length];
}

// ================================================================ v3 (design/pencil-v3.txt)
// Neutral greys + a few accents; Inter for chrome, JetBrains Mono only for
// terminal, diff, code/paths and keys. 8pt grid, radius 4/6/12/full, no shadows.

/** v3 type scale (tokens.md §4 v3): Inter unless noted. Full literals for `nsh build`. */
export type V3TextSize = "xs" | "sm" | "md" | "lg" | "xl" | "title";

export const V3_TEXT: Record<V3TextSize, string> = {
  xs: "text-[11px] leading-[14px] font-semibold",
  sm: "text-[12px] leading-[16px]",
  md: "text-[13px] leading-[18px]",
  lg: "text-[15px] leading-[20px] font-semibold",
  xl: "text-[20px] leading-[26px] font-semibold",
  title: "text-[34px] leading-[40px] font-bold",
};

/** v3 radius: sm keys/badges, row rows/pills/buttons, card cards/sheets, pill tab bar/capsules. */
export const V3_RADIUS = {
  sm: "rounded-[4px]",
  row: "rounded-[6px]",
  card: "rounded-[12px]",
  pill: "rounded-full",
} as const;

/** v3 colour roles as text classes (theme.json v3 names). */
export type V3Tone = "strong" | "text" | "muted" | "faint" | "blue" | "amber" | "red" | "green" | "teal" | "on";

export const V3_TEXT_TONE: Record<V3Tone, string> = {
  strong: "text-strong",
  text: "text-foreground",
  muted: "text-muted-foreground",
  faint: "text-faint",
  blue: "text-tone-blue",
  amber: "text-tone-amber",
  red: "text-tone-red",
  green: "text-tone-green",
  teal: "text-tone-teal",
  on: "text-on-tone",
};

/**
 * The five v3 states. One colour per meaning: blue = working (spinner) and
 * done-unseen (dot), amber = needs you (pill), red = failed (pill, errors only),
 * idle = nothing drawn and the row dimmed.
 */
export type V3Status = "working" | "done" | "needs-you" | "failed" | "idle";

/** The one resolver's AgentStatus (resolveAgentStatus / paneStatus) → the v3 state.
 * blocked and needs-you are both "needs you" (amber); error is "failed"; unknown draws nothing. */
export function v3Status(s: AgentStatus): V3Status {
  switch (s) {
    case "working":
      return "working";
    case "done":
      return "done";
    case "blocked":
    case "needs-you":
      return "needs-you";
    case "error":
      return "failed";
    default:
      return "idle";
  }
}

/** Accessible / test label of each v3 state. */
export const V3_STATUS_LABEL: Record<V3Status, string> = {
  working: "working",
  done: "done",
  "needs-you": "Needs you",
  failed: "Failed",
  idle: "idle",
};

/** A row with this status is dimmed (idle shows nothing else). */
export const v3Dimmed = (s: V3Status): boolean => s === "idle";

/** Project avatar colours (LetterAvatar), as background classes. Never red: red means failed. */
/** Order chosen so the mockups' names land on their colours ("app" teal, "api" blue). */
export const PROJECT_COLORS = ["bg-tone-amber", "bg-tone-teal", "bg-tone-blue", "bg-tone-green"] as const;

/** A stable project colour from its name (same name, same colour on every surface). */
export function projectColor(name: string): (typeof PROJECT_COLORS)[number] {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

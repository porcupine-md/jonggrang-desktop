// Pure helpers of the machines screens: connection state per machine, dates,
// pairing input parsing. No UI here, so they are easy to test.
import type { ConnState, Grant, HostInfo, Machine, MachineInstall, MachineKind, Mode, PairStep } from "../../store";
import { resolveAgentStatus, stdioError, type AgentStatus, type PaneStatusSource, type ConnectionStatus, type StdioError, type Tone } from "../../ui";

/** How a machine is reached (`kind`, or the transport of an older core). */
export function machineKind(m: Machine): MachineKind {
  const k = m.kind ?? m.transport;
  return k === "ssh" || k === "local" || k === "lite" ? k : "iroh";
}

/** A machine name as a testID part: lower case, runs of other characters as one dash. */
export function machineSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
}

/** The transport tag on machine rows and the machine page. */
export function transportTag(m: Machine): string {
  return { ssh: "SSH", local: "Local", lite: "LAN", iroh: "Tunnel" }[machineKind(m)];
}

/** True for ssh / local machines (stdio: added, not paired). */
export const isStdio = (m: Machine) => machineKind(m) === "ssh" || machineKind(m) === "local";

/** The ssh target of an ssh machine, else null. */
export function machineTarget(m: Machine): string | null {
  return machineKind(m) === "ssh" ? (m.target ?? m.ticket ?? null) || null : null;
}

/** The meta after a machine's name: `control · me@box · session main`. */
export function machineMeta(m: Machine, mode: Mode | null | undefined): string {
  return [mode ?? m.mode, machineTarget(m), m.session ? `session ${m.session}` : null].filter(Boolean).join(" · ");
}

/** Machines in list order: "This computer" (local) first, the rest as saved. */
export function sortMachines(list: Machine[]): Machine[] {
  return [...list.filter((m) => machineKind(m) === "local"), ...list.filter((m) => machineKind(m) !== "local")];
}

/** The ssh / local failure of `machine`'s connection, with friendly text, or null. */
export function connProblem(conn: ConnState, m: Machine): StdioError | null {
  if (conn.machine !== m.name || !conn.reason || conn.state === "online" || conn.state === "connecting") return null;
  return stdioError(conn.reason, machineTarget(m) ?? (machineKind(m) === "local" ? "this computer" : undefined));
}

/** A typed ssh target: `user@host[:port]` or an alias, no spaces. */
export function validSshTarget(t: string): boolean {
  const s = t.trim();
  return /^([^\s@:]+@)?[^\s@]+$/.test(s);
}

/** The §6 connection status of `machine` given the store's one connection. */
export function machineConn(conn: ConnState, machine: string): ConnectionStatus {
  if (conn.machine !== machine) return "offline";
  switch (conn.state) {
    case "online":
      return "online";
    case "connecting":
      return "connecting";
    case "revoked":
    case "not_paired":
      return "revoked";
    default:
      return "offline";
  }
}

/** A one-line description of the connection to `machine` (machine rows, page header). */
export function connLine(conn: ConnState, machine: string): string {
  if (conn.machine !== machine) return "not connected";
  // An ssh / local failure says what went wrong, not "pair again".
  const stdio = conn.state !== "online" && conn.state !== "connecting" && conn.reason ? stdioError(conn.reason) : null;
  if (stdio) return conn.state === "offline" && conn.retry_in_ms ? `${stdio.title} · retrying in ${Math.ceil(conn.retry_in_ms / 1000)}s` : stdio.title;
  switch (conn.state) {
    case "online":
      return ["online", conn.transport && conn.transport !== "mock" ? conn.transport : null, conn.mode].filter(Boolean).join(" · ");
    case "connecting":
      return conn.attempt && conn.attempt > 1 ? `connecting… (attempt ${conn.attempt})` : "connecting…";
    case "offline":
      return conn.retry_in_ms ? `offline · reconnecting in ${Math.ceil(conn.retry_in_ms / 1000)}s` : "offline · reconnecting…";
    case "revoked":
      return "access revoked on the host · pair again";
    case "not_paired":
      return "not paired · pair again";
    case "mode_too_low":
      return `needs ${conn.required ?? "more"} access${conn.granted ? ` (granted ${conn.granted})` : ""}`;
    case "incompatible":
      return conn.reason ? `incompatible host: ${conn.reason}` : "incompatible host";
    case "stopped":
      return "jonggrang is not running on the host";
    default:
      return conn.reason ?? "idle";
  }
}

/** Mode pill text and tone; `full` shows nothing (§4.2). */
export function modePill(mode: Mode | null | undefined): { label: string; tone: Tone } | null {
  if (mode === "read-only") return { label: "read-only", tone: "warn" };
  if (mode === "control") return { label: "control", tone: "info" };
  return null;
}

/** Unix seconds → `YYYY-MM-DD` (UTC), or null. */
export function day(secs: number | null | undefined): string | null {
  if (!secs) return null;
  return new Date(secs * 1000).toISOString().slice(0, 10);
}

/** The pairing line of a machine: `paired 2026-12-01 · expires 2027-01-31 · mode control`. */
export function pairingLine(m: Machine): string {
  if (isStdio(m)) {
    const how = machineKind(m) === "ssh" ? `ssh ${machineTarget(m) ?? ""}`.trim() : "jonggrang on this computer";
    return [m.store === "builtin" ? "not saved yet" : `added ${day(m.added) ?? "?"}`, how, m.session ? `session ${m.session}` : null, `mode ${m.mode}`].filter(Boolean).join(" · ");
  }
  const parts = [`paired ${day(m.added) ?? "?"}`];
  const exp = day(m.expires);
  parts.push(exp ? `expires ${exp}` : "no expiry");
  parts.push(`mode ${m.mode}`);
  parts.push(m.transport);
  return parts.join(" · ");
}

/** True when `text` looks like a `jonggrang://pair?...` link. */
export function isPairUri(text: string): boolean {
  return text.trim().startsWith("jonggrang://pair");
}

/** Normalizes a typed pairing code: upper-case, no spaces or dashes. */
export function cleanCode(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase();
}

/** The result line after pairing: "Paired as control until 2027-01-31". */
export function pairedLine(m: Machine): string {
  const exp = day(m.expires);
  return `Paired ${m.name} as ${m.mode}${exp ? ` until ${exp}` : ""}`;
}

/**
 * Agent status (any harness word) → the ui kit's AgentStatus. The shared
 * agentStatus() maps everything the same except a missing/empty status, which
 * it calls "unknown"; on a machine page an agent with no status is idle, so
 * that one case is kept here. `pane` (the agent's pane, preferred: its host
 * program_status and unseen flag; or a bare pane status string) is merged in by the shared resolveAgentStatus() precedence (tokens.md §6).
 */
export function agentStatusOf(status?: string | null, pane?: PaneStatusSource | string | null): AgentStatus {
  const resolved = resolveAgentStatus(pane, status);
  if ((status ?? "") === "" && resolved === "unknown") return "idle";
  return resolved;
}

/** Uptime in seconds → `3d 4h`, `5h 12m`, `7m`; null when unknown. */
export function uptime(secs: number | null | undefined): string | null {
  if (secs == null || secs < 0) return null;
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** host_info as label/value rows for the machine page (missing fields are left out). */
export function hostRows(h: HostInfo): { label: string; value: string }[] {
  const rows = [
    { label: "host", value: h.host },
    { label: "jonggrang", value: h.version },
    { label: "os", value: [h.os, h.arch].filter(Boolean).join(" ") },
    { label: "uptime", value: uptime(h.uptime_secs) ?? "" },
  ];
  return rows.filter((r) => r.value !== "");
}

/** The granted mode line: `full`, `control · session main · projects app, web`. */
export function grantLine(g: Grant): string {
  const parts: string[] = [g.mode];
  if (g.session) parts.push(`session ${g.session}`);
  if (g.sessions && g.sessions.length) parts.push(`sessions ${g.sessions.join(", ")}`);
  if (g.projects && g.projects.length) parts.push(`projects ${g.projects.join(", ")}`);
  return parts.join(" · ");
}

/** 0.48 tools the live features need; a host that lacks any of them is older. */
export const LIVE_TOOLS = ["host_info", "layout_get", "mark_seen"];

/**
 * The "update the host" hint, or null. An older (0.47) host grants nothing at
 * initialize and does not list the 0.48 tools.
 */
export function oldHostHint(grant: Grant | null, supports: (tool: string) => boolean, version?: string | null): string | null {
  const missing = grant === null || LIVE_TOOLS.some((t) => !supports(t));
  if (!missing) return null;
  const v = version && !version.startsWith("0.48") ? version : "0.47";
  return `host is on ${v}, update for live panes`;
}

/** A pairing step as a glyph, tone and line (the pairing sheet's progress row). */
export function pairStepLine(s: PairStep): { glyph: string; tone: Tone; text: string } {
  switch (s.step) {
    case "connecting":
      return { glyph: "◌", tone: "info", text: "Connecting to the host…" };
    case "waiting_for_approval":
      return { glyph: "◌", tone: "info", text: "Waiting for approval on the host…" };
    case "approved":
      return { glyph: "●", tone: "ok", text: "Approved" };
    case "denied":
      return { glyph: "✖", tone: "error", text: `Declined on the host${s.reason ? `: ${s.reason}` : ""}` };
    case "expired":
      return { glyph: "⊘", tone: "warn", text: `Code expired${s.reason ? `: ${s.reason}` : ""}` };
  }
}

/** Session names: letters, digits, `-` and `_`, as the host accepts. */
export function validSessionName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name.trim());
}

/** The text after a successful `jonggrang machine install` (0.53). */
export function installDoneText(r: MachineInstall, host: string): string {
  const v = r.version ? `jonggrang ${r.version}` : "jonggrang";
  if (!r.installed) return `${v} is already on ${host}. Connecting again…`;
  return `${r.was ? `Updated ${host} from ${r.was} to` : `Installed`} ${v}${r.was ? "" : ` on ${host}`}. Connecting again…`;
}

/** A failed install, without its `[code]` and error prefixes (the reason is the ssh / download text). */
export function installErrorText(e: unknown): string {
  const t = (e instanceof Error ? e.message : String(e)).trim();
  if (/\[install_unsupported\]/.test(t)) return "This computer's jonggrang cannot install on a host: update it to 0.53 or later, or run the command below there.";
  if (/\[jonggrang_missing\]/.test(t)) return "jonggrang is not installed on this computer, so it cannot install it on the host. Run the command below there.";
  const m = /\[install_failed\]\s*([\s\S]*)$/.exec(t);
  return `The install failed: ${(m ? m[1] : t).trim() || "no reason given"}`;
}

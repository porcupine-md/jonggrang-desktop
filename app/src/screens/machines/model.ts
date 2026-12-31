// Pure helpers of the machines screens: connection state per machine, dates,
// pairing input parsing. No UI here, so they are easy to test.
import type { ConnState, Machine, Mode } from "../../store";
import type { ConnectionStatus, Tone } from "../../ui";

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

/** Agent status (any harness word) → the ui kit's AgentStatus. */
export function agentStatusOf(status?: string | null): "working" | "blocked" | "needs-you" | "done" | "error" | "idle" | "unknown" {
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
    case "":
      return "idle";
    default:
      return "unknown";
  }
}

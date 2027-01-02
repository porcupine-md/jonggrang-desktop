// User-facing error text. Rejected host promises read `[code] tool: message`
// (native-error-codes), older paths `code: message` or `unsupported: …`.
// parseError() splits that apart; errorText() is what a toast or inline error
// line shows: a short label per known code plus the host's own words, never
// the raw prefix. Code that branches on the error reads parseError().code.

/** The host's machine-readable error codes (operator-mcp.md "Error codes"). */
export const ERROR_CODES = [
  "unknown_tool",
  "mode",
  "confirm_denied",
  "confirm_timeout",
  "confirm_nobody",
  "project_not_found",
  "project_ambiguous",
  "no_board",
  "out_of_scope",
  "refused",
  "bad_argument",
  "not_found",
  "rate_limited",
  "failed",
  // 0.53 structured codes (data.code) with no finer code of their own.
  "not_running",
  "conflict",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number] | "unsupported";

/** What the UI says per code (the host's own text shows after it). */
export const ERROR_LABEL: Record<ErrorCode, string> = {
  unknown_tool: "Not available on this host",
  unsupported: "Not available on this host",
  mode: "Not allowed in this device's mode",
  confirm_denied: "Denied on the host",
  confirm_timeout: "No answer on the host (timed out)",
  confirm_nobody: "Nobody on the host to confirm",
  project_not_found: "Project not found",
  project_ambiguous: "Project is ambiguous",
  no_board: "No board for this project",
  out_of_scope: "Outside this device's scope",
  refused: "Refused by the host",
  bad_argument: "Bad argument",
  not_found: "Not found",
  rate_limited: "Too many requests",
  failed: "Failed",
  not_running: "The team isn't running",
  conflict: "Not possible right now",
};

export const isErrorCode = (s: string): s is ErrorCode => s === "unsupported" || (ERROR_CODES as readonly string[]).includes(s);

export interface ParsedError {
  /** The code from the prefix, or null when the text carries none. */
  code: ErrorCode | null;
  /** The text without the code and tool prefixes (empty when only a code came). */
  message: string;
  /** The text as received. */
  raw: string;
}

const rawText = (e: unknown): string => (e instanceof Error ? e.message : e == null ? "" : String(e));

/**
 * Splits `[code] tool: message` (also `code: message`, `code: tool: message`
 * and `unsupported: …`). Unknown words in brackets or before a colon are kept
 * as text; a `snake_case: ` tool name after the code is dropped.
 */
export function parseError(e: unknown): ParsedError {
  const raw = rawText(e).trim();
  let msg = raw;
  let code: ErrorCode | null = null;
  for (let i = 0; i < 2 && !code; i++) {
    const m = /^\[([a-z_]+)\]\s*/.exec(msg) ?? /^([a-z_]+):\s*/.exec(msg);
    if (!m || !isErrorCode(m[1])) break;
    code = m[1];
    msg = msg.slice(m[0].length);
  }
  // The SDK's "{tool}: {message}" (tool names are snake_case, e.g. git_commit).
  const tool = /^([a-z]+_[a-z_]+):\s*/.exec(msg);
  if (tool && !isErrorCode(tool[1])) msg = msg.slice(tool[0].length);
  return { code, message: code ? msg : msg || raw, raw };
}

const lower = (s: string) => s.toLowerCase();

/** What the app says when a call reached a team that is not running (its candi session is
 * stopped, or the agent has no pane), instead of the host's CLI text. */
export const TEAM_NOT_RUNNING = "This agent's team isn't running";

const TEAM_DOWN_RE =
  /candi is not running|is not running in a candi session|has no pane \(gone or not started\)|no socket at sessions\//i;

/** Whether `e` says the team (its candi session) is not running: the Stop on a stale session
 * ("candi is not running"), a project whose session is gone, an agent without a pane, or the
 * 0.53 code `not_running`. */
export function isTeamNotRunning(e: unknown): boolean {
  return TEAM_DOWN_RE.test(rawText(e)) || parseError(e).code === "not_running";
}

/**
 * The text a user sees: `<label>: <host message>` for a known code (the
 * message's own copy of the label is not repeated), the bare message for
 * `failed` or no code.
 */
export function errorText(e: unknown): string {
  const stdio = stdioError(e);
  if (stdio) return `${stdio.title}. ${stdio.hint}`;
  if (isTeamNotRunning(e)) return `${TEAM_NOT_RUNNING}. Start it on the host, then retry.`;
  const { code, message } = parseError(e);
  if (!code) return message;
  if (code === "failed") return message || ERROR_LABEL.failed;
  const label = ERROR_LABEL[code];
  let detail = message;
  if (lower(detail).startsWith(lower(label))) detail = detail.slice(label.length).replace(/^[\s:.,-]+/, "");
  if (code === "unsupported" || code === "unknown_tool") {
    // "unknown tool: grep" says nothing the label does not.
    detail = detail.replace(/^unknown tool:?\s*/i, "");
  }
  return detail && lower(detail) !== lower(label) ? `${label}: ${detail}` : label;
}

// ---------------------------------------------------------------- ssh / local (stdio)

/** The codes the stdio transport (ssh / local) puts in its error text (bridge/README.md "Transports"). */
export const STDIO_CODES = ["ssh_missing", "ssh_auth", "ssh_host_key", "unreachable", "jonggrang_missing", "jonggrang_old", "exited", "startup"] as const;

export type StdioCode = (typeof STDIO_CODES)[number];

/** The command that installs (or updates) jonggrang on a host. */
export const INSTALL_COMMAND = "curl -fsSL https://jonggrang.dev/install.sh | sh";

export interface StdioError {
  code: StdioCode;
  /** One line: what went wrong ("SSH login to box refused"). */
  title: string;
  /** What to do about it. */
  hint: string;
  /** jonggrang is missing or too old on the host: show the install instructions. */
  install: boolean;
  /** The ssh / jonggrang stderr tail, when it came with one. */
  stderr: string | null;
  /** `startup` (jonggrang 0.54+): the operator server's own startup code (`not_running`,
   * `not_found`, `version`, `config`, …); null for every other code. */
  startup?: string | null;
}

/** Fallback hints for a 0.54 startup failure that came without one. */
const STARTUP_HINTS: Record<string, string> = {
  not_running: "Start the team there (jonggrang up), then connect again.",
  version: "Update jonggrang there, then connect again.",
  config: "Fix the jonggrang config there, then connect again.",
};

const STDIO_RE = new RegExp(`\\[(${STDIO_CODES.join("|")})\\]\\s*([\\s\\S]*)$`);

/**
 * The `[code]` of an ssh / local connection error, with friendly text, or null.
 * The code may follow an SDK prefix ("not paired with the host: [ssh_auth] …"),
 * so it is looked for anywhere. `host` names the machine in the text (default:
 * the ssh target from the message, or "this computer").
 */
export function stdioError(e: unknown, host?: string): StdioError | null {
  const m = STDIO_RE.exec(rawText(e));
  if (!m) return null;
  const code = m[1] as StdioCode;
  const rest = m[2];
  const tail = /\(stderr: ([\s\S]*)\)\s*$/.exec(rest);
  const stderr = tail ? tail[1].trim() || null : null;
  const target = /^ssh (\S+?):?\s/.exec(rest)?.[1] ?? null;
  const local = /local jonggrang|this computer/.test(rest) && !target;
  const h = host ?? target ?? (local ? "this computer" : "the host");
  const T = (title: string, hint: string, install = false): StdioError => ({ code, title, hint, install, stderr });
  switch (code) {
    case "ssh_missing":
      return T("ssh is not installed on this computer", "Install OpenSSH, then connect again.");
    case "ssh_auth":
      return T(
        `SSH login to ${h} was refused`,
        "Add your key to ssh-agent (ssh-add) or set an IdentityFile for this host in ~/.ssh/config. The app never asks for a password.",
      );
    case "ssh_host_key":
      return T(`The host key of ${h} is not trusted`, `Run ssh ${target ?? h} once in a terminal to accept the key, then connect again.`);
    case "unreachable":
      return T(`Can't reach ${h}`, "Check the address, your network or VPN. The app keeps retrying.");
    case "jonggrang_missing":
      return T(`jonggrang is not installed on ${h}`, `Install jonggrang on ${h}; it must be on PATH or in ~/.local/bin.`, true);
    case "jonggrang_old":
      return T(`jonggrang on ${h} is too old`, `Update jonggrang on ${h} to 0.48 or later.`, true);
    case "exited":
      return T(`jonggrang on ${h} stopped`, "Reconnecting…");
    case "startup": {
      // Bridge text (jonggrang 0.54 `{"jonggrang_error": …}`): `<code>: <message> (hint: <hint>)`.
      const m = /^(\w+):\s*([\s\S]*?)(?:\s*\(hint: ([\s\S]*)\))?\s*$/.exec(rest);
      const sc = m?.[1] ?? "internal";
      const msg = (m?.[2] ?? rest).trim();
      const hint = m?.[3]?.trim() || STARTUP_HINTS[sc] || "Fix it there, then connect again.";
      return { code, title: `jonggrang on ${h} could not start: ${msg}`, hint, install: sc === "version", stderr: null, startup: sc };
    }
  }
}

/** errorText(), naming `host` in the ssh / local texts. */
export function connectErrorText(e: unknown, host?: string): string {
  const s = stdioError(e, host);
  return s ? `${s.title}. ${s.hint}` : errorText(e);
}

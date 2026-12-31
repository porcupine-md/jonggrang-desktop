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

/**
 * The text a user sees: `<label>: <host message>` for a known code (the
 * message's own copy of the label is not repeated), the bare message for
 * `failed` or no code.
 */
export function errorText(e: unknown): string {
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

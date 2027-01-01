// Pure helpers of the agent pane view: which pane an item shows, the agent
// and task behind it, the status phrase, and terminal input → pane actions.
// No UI here (tested through panes.test.tsx).
import { paneInRoot, type Agent, type Pane, type Store, type TaskSummary } from "../../store";
import { parseError, resolveAgentStatus, type AgentStatus, type ConfirmSpec } from "../../ui";
import type { NavItem } from "../types";

/**
 * The pane an agent item shows: its `pane` id, else the agent's pane, else a pane titled `name`.
 * With `root` (the open project's path) never a pane of another project: pane ids repeat across
 * candi sessions and every team has a `lead`, so keys and text would go to someone else's agent.
 */
export function resolvePane(panes: Pane[], item: NavItem, root?: string | null): Pane | null {
  if (item.kind !== "agent") return null;
  const mine = root ? panes.filter((p) => paneInRoot(p, root)) : panes;
  if (item.pane) {
    const byId = mine.find((p) => p.id === item.pane);
    if (byId) return byId;
  }
  return mine.find((p) => p.agent?.name === item.name) ?? mine.find((p) => !p.agent && p.title === item.name) ?? null;
}

/** The team agent of a pane (by name), if it is an agent pane. */
export function agentOf(store: Store, pane: Pane | null, name: string): Agent | null {
  const n = pane?.agent?.name ?? name;
  return store.agents().find((a) => a.name === n) ?? null;
}

const LIVE: Record<string, number> = { approval: 0, blocked: 1, running: 2, claimed: 3, waiting: 4, review: 5 };

/** The agent's current task: the most urgent live task assigned to it. */
export function taskOf(tasks: TaskSummary[], agent: string): TaskSummary | null {
  const mine = tasks.filter((t) => t.assignee === agent && t.status && t.status in LIVE);
  mine.sort((a, b) => LIVE[a.status as string] - LIVE[b.status as string]);
  return mine[0] ?? null;
}

/** The pane's status: the pane's live agent status, else the board's. */
export function paneStatus(pane: Pane | null, agent: Agent | null): AgentStatus {
  if (!pane?.agent && !agent) return "unknown";
  return resolveAgentStatus(pane, agent?.status);
}

/** `working`, `blocked: permission`, `idle`… for the header's second line. */
export function statusPhrase(status: AgentStatus, task: TaskSummary | null): string {
  if (task?.status === "approval") return "awaiting approval";
  switch (status) {
    case "blocked":
    case "needs-you":
      return "needs input";
    case "error":
      return "error";
    case "unknown":
      return "";
    default:
      return status;
  }
}

/** The last non-empty line of the pane text. */
export function lastLine(text: string): string {
  const lines = text.replace(/\s+$/, "").split("\n");
  return (lines[lines.length - 1] ?? "").trim();
}

/** screens.md G3 fallback: a y/n question when the last line ends in `(y/n)`. */
export function yesNoPrompt(text: string): string | null {
  const l = lastLine(text);
  return /\(y\/n\)\s*\??$/i.test(l) ? l : null;
}

/** A confirm the pane is showing, with the keys that answer it. */
export interface PaneConfirm {
  /** The question line (`Allow edit? (y/n)`, `Do you want to proceed?`). */
  question: string;
  /** The key that answers yes. */
  yes: string;
  /** The key that answers no. */
  no: string;
  /** "Yes, and don't ask again …" when the menu offers it. */
  always?: { key: string; label: string };
  /** What No does, for the mobile sheet's footnote. */
  noHint: string;
  /** What is asked about, when the pane says: the box's heading ("Bash command"), the command, its description. */
  heading?: string;
  command?: string;
  detail?: string;
}

/** How long a confirm has waited, as on the inbox rows: `now`, `2m`, `3h`. */
export function askAge(since: number | null, now = Date.now()): string {
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 30) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** The sheet's title after the agent's name: "wants to run a command", "wants to edit a file", else "is asking". */
export function confirmAsk(cf: PaneConfirm | null): string {
  const h = `${cf?.heading ?? ""}`;
  if (/command|bash|shell/i.test(h)) return "wants to run a command";
  if (/edit|write|create|update/i.test(h)) return "wants to edit a file";
  if (/fetch|web/i.test(h)) return "wants to fetch a page";
  return "is asking";
}

/** `Allow Bash(npm test)? (y/n)` → heading Bash, command npm test; `Allow edit to x? (y/n)` → command "edit to x". */
function yesNoSubject(line: string): Pick<PaneConfirm, "heading" | "command"> {
  const m = /^\W*(?:Allow|Run|Approve)\s+(.+?)\s*\?\s*\(y\/n\)\s*\??$/i.exec(line);
  if (!m) return {};
  const tool = /^(\w+)\((.+)\)$/.exec(m[1]);
  return tool ? { heading: `${tool[1]} command`, command: tool[2] } : { command: m[1] };
}

const MENU_OPTION = /^[\s│|]*(?:[❯›>)]\s*)?(\d)\.\s+(.+?)[\s│|]*$/;
const BOX_EDGE = /^[\s│|]+|[\s│|]+$/g;

/**
 * The confirm the pane ends with: a `(y/n)` last line (G3 fallback), or a
 * Claude Code style numbered menu ("Do you want to proceed?" then `1. Yes`,
 * `2. Yes, and don't ask again …`, `3. No …`) in the last lines. Nothing else
 * counts: the UI never invents a choice the program does not offer.
 */
export function paneConfirm(text: string): PaneConfirm | null {
  const yn = yesNoPrompt(text);
  if (yn) {
    // A `(y/n)` line right under Claude Code's menu box: the box says more (description,
    // Always allow), so answer through the menu and keep the short line as the question.
    const above = text.replace(/\s+$/, "").split("\n").slice(0, -1);
    const end = above.filter((l) => l.trim()).pop() ?? "";
    const menu = /^\s*[╰└]/.test(end) || MENU_OPTION.test(end) ? menuConfirm(above) : null;
    if (menu) return { ...menu, question: yn };
    return { question: yn, yes: "y", no: "n", noHint: "No sends n", ...yesNoSubject(yn) };
  }
  return menuConfirm(text.replace(/\s+$/, "").split("\n"));
}

/** Claude Code's numbered menu in the last lines (see paneConfirm). */
function menuConfirm(all: string[]): PaneConfirm | null {
  const lines = all.slice(-14);
  let qi = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/\bDo you want to\b.*\?/.test(lines[i])) {
      qi = i;
      break;
    }
  }
  if (qi < 0) return null;
  const options = lines
    .slice(qi + 1)
    .map((l) => MENU_OPTION.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ key: m[1], label: m[2].trim() }));
  const always = options.find((o) => /don.t ask again|always/i.test(o.label));
  const yes = options.find((o) => /^yes\b/i.test(o.label) && o !== always);
  const no = options.find((o) => /^no\b/i.test(o.label));
  if (!yes || !no) return null;
  const what = always ? /don.t ask again for\s+(.+?)(?:\s+commands)?(?:\s+in\s.*)?$/i.exec(always.label) : null;
  // The box above the question: heading, the command (indented), its description.
  let top = qi - 1;
  while (top >= 0 && !/^\s*[╭┌]/.test(lines[top]) && !/^\s*[●⏺]/.test(lines[top])) top--;
  const body = lines
    .slice(top + 1, qi)
    .map((l) => l.replace(BOX_EDGE, ""))
    .filter((l) => l.trim());
  const subject: Pick<PaneConfirm, "heading" | "command" | "detail"> =
    body.length >= 2
      ? { heading: body[0].trim(), command: body[1].trim(), detail: body.slice(2).map((l) => l.trim()).join(" ") || undefined }
      : body.length === 1
        ? { command: body[0].trim() }
        : {};
  return {
    ...subject,
    question: lines[qi].replace(BOX_EDGE, ""),
    yes: yes.key,
    // Claude Code: Esc is "No, and tell Claude what to do differently".
    no: "esc",
    always: always ? { key: always.key, label: what ? `Always allow ${what[1]}` : "Always allow" } : undefined,
    noHint: "No sends esc",
  };
}

/** A path with the home directory as `~` (`/home/me/code/app` → `~/code/app`). The host does not
 * report its home directory, so this goes by the usual home roots. */
export function tildePath(path: string): string {
  return path.replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/, "~");
}

/** The panes of the same host tab as `pane` (mobile swipe and pane map). */
export function siblings(panes: Pane[], pane: Pane | null): Pane[] {
  if (!pane) return [];
  return panes.filter((p) => p.tab === pane.tab);
}

/** A label for a pane (agent name, else its title, else its id). */
export const paneLabel = (p: Pane) => p.agent?.name ?? p.title ?? p.id;

/** The item that opens `p` (desktop split, mobile push). */
export function paneItem(p: Pane, base?: NavItem): NavItem {
  const project = base && base.kind === "agent" ? base.project : null;
  const machine = base && base.kind === "agent" ? base.machine : null;
  return { kind: "agent", name: paneLabel(p), pane: p.id, project: p.project ?? project ?? null, machine: machine ?? null };
}

// ---------------------------------------------------------------- terminal input

/** One step of terminal input for the pane: literal text, or a named key (`pane_keys`). */
export type PaneInput = { text: string } | { key: string };

const ESCAPES: Record<string, string> = {
  "\x1b[A": "up",
  "\x1b[B": "down",
  "\x1b[C": "right",
  "\x1b[D": "left",
  "\x1bOA": "up",
  "\x1bOB": "down",
  "\x1bOC": "right",
  "\x1bOD": "left",
  "\x1b[H": "home",
  "\x1b[F": "end",
  "\x1bOH": "home",
  "\x1bOF": "end",
  "\x1b[1~": "home",
  "\x1b[4~": "end",
  "\x1b[2~": "insert",
  "\x1b[3~": "delete",
  "\x1b[5~": "pageup",
  "\x1b[6~": "pagedown",
  "\x1b[Z": "shift+tab",
  "\x1bOP": "f1",
  "\x1bOQ": "f2",
  "\x1bOR": "f3",
  "\x1bOS": "f4",
  "\x1b[15~": "f5",
  "\x1b[17~": "f6",
  "\x1b[18~": "f7",
  "\x1b[19~": "f8",
  "\x1b[20~": "f9",
  "\x1b[21~": "f10",
  "\x1b[23~": "f11",
  "\x1b[24~": "f12",
};
/** Longest first, so `\x1b[15~` wins over a shorter prefix. */
const ESCAPE_LIST = Object.keys(ESCAPES).sort((a, b) => b.length - a.length);

/** xterm's modifier parameter (`\x1b[1;5A`: 5) → key-name modifiers. */
const XTERM_MODS: Record<string, string> = {
  "2": "shift+",
  "3": "alt+",
  "4": "alt+shift+",
  "5": "ctrl+",
  "6": "ctrl+shift+",
  "7": "ctrl+alt+",
  "8": "ctrl+alt+shift+",
};
const XTERM_FINAL: Record<string, string> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", P: "f1", Q: "f2", S: "f4" };
const XTERM_TILDE: Record<string, string> = { "2": "insert", "3": "delete", "5": "pageup", "6": "pagedown", "15": "f5", "17": "f6", "18": "f7", "19": "f8", "20": "f9", "21": "f10", "23": "f11", "24": "f12" };
/** A modified cursor / editing / function key: `\x1b[1;5A` (ctrl+up), `\x1b[3;2~` (shift+delete). */
const MODIFIED_KEY = /^\x1b\[(?:1;([2-8])([ABCDHFPQS])|(\d+);([2-8])~)/;

/**
 * What the local emulator answers to the program's queries (device attributes,
 * cursor position, colour reports, focus events). They are not the user's keys
 * and the host's own terminal answers the program already, so they are dropped.
 */
const ANSWER = /^(?:\x1b\[\?[\d;]*c|\x1b\[>[\d;]*c|\x1b\[\d+;\d+R|\x1b\[[IO]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))/;

/** Bracketed-paste markers (xterm mode 2004). */
export const PASTE_START = "\x1b[200~";
export const PASTE_END = "\x1b[201~";

/**
 * The text a paste sends to a pane. A multi-line paste is wrapped in bracketed-paste
 * markers, with its line ends as Return (what a real terminal sends), so a shell, an
 * editor or an agent prompt that reads bracketed pastes takes it as one block instead
 * of running each line as it arrives. We cannot read the pane's mode 2004 (pane_read
 * gives the screen only), so the markers always go; a program that never asked for
 * them sees them as stray input (readline, zsh, vim, less and Claude Code all ask).
 * A single line goes as it is.
 */
export function pasteText(t: string): string {
  if (!/[\r\n]/.test(t)) return t;
  const body = t.replace(/\r\n?|\n/g, "\r");
  return PASTE_START + body + PASTE_END;
}

/**
 * Splits what a `Terminal` reports (`onData`) into literal text and named keys
 * (`pane_keys` names): Return → `enter`, Esc, arrows, Home/End, PgUp/PgDn,
 * Insert/Delete, F1-F12 (with xterm's ctrl/alt/shift forms), Tab, Shift+Tab,
 * Backspace, `ctrl+<letter>`, `ctrl+space` and Alt+key (`\x1b` + a character →
 * `alt+<char>`). Bracketed pastes come through as text (a multi-line one
 * stays bracketed, see `pasteText`). The emulator's own
 * answers to queries are dropped. With `valid` (the host's key names), a key it
 * cannot name (`home`, `pageup`… are not 0.48 key names) goes as its raw
 * sequence in the text instead.
 */
export function parseTerminalData(data: string, valid?: (key: string) => boolean): PaneInput[] {
  const out: PaneInput[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ text });
    text = "";
  };
  const key = (k: string, raw: string) => {
    if (valid && !valid(k)) {
      text += raw;
      return;
    }
    flush();
    out.push({ key: k });
  };
  let i = 0;
  while (i < data.length) {
    if (data.startsWith("\x1b[200~", i)) {
      const end = data.indexOf("\x1b[201~", i + 6);
      const stop = end < 0 ? data.length : end;
      text += pasteText(data.slice(i + 6, stop));
      i = end < 0 ? data.length : end + 6;
      continue;
    }
    if (data[i] === "\x1b") {
      const rest = data.slice(i);
      const ans = ANSWER.exec(rest);
      if (ans) {
        i += ans[0].length;
        continue;
      }
      const mod = MODIFIED_KEY.exec(rest);
      if (mod) {
        const name = mod[2] ? XTERM_FINAL[mod[2]] : XTERM_TILDE[mod[3]];
        if (name) {
          key(XTERM_MODS[mod[1] ?? mod[4]] + name, mod[0]);
          i += mod[0].length;
          continue;
        }
      }
      const esc = ESCAPE_LIST.find((s) => rest.startsWith(s));
      if (esc) {
        key(ESCAPES[esc], esc);
        i += esc.length;
        continue;
      }
      // Alt+key: ESC then one character (not the start of a sequence).
      const next = data[i + 1];
      if (next !== undefined && next !== "[" && next !== "O" && next !== "\x1b") {
        const code = next.charCodeAt(0);
        if (next === "\r") key("alt+enter", "\x1b\r");
        else if (next === "\x7f") key("alt+backspace", "\x1b\x7f");
        else if (code > 0 && code < 27) key(`ctrl+alt+${String.fromCharCode(code + 96)}`, data.slice(i, i + 2));
        else if (code >= 32) key(`alt+${next === " " ? "space" : next}`, data.slice(i, i + 2));
        else {
          key("esc", "\x1b");
          i += 1;
          continue;
        }
        i += 2;
        continue;
      }
    }
    const c = data[i];
    const code = c.charCodeAt(0);
    if (c === "\r" || c === "\n") key("enter", c);
    else if (c === "\x1b") key("esc", c);
    else if (c === "\t") key("tab", c);
    else if (c === "\x7f" || c === "\b") key("backspace", c);
    else if (c === "\x00") key("ctrl+space", c);
    else if (code > 0 && code < 27) key(`ctrl+${String.fromCharCode(code + 96)}`, c);
    else if (code >= 28 && code < 32) key(`ctrl+${"\\]^_"[code - 28]}`, c);
    else text += c;
    i += 1;
  }
  flush();
  return out;
}

/**
 * What the frame says when the host refused typing into a pane, or null for any other
 * error. In control mode a 0.51 host asks for a confirm in candi before pane_send /
 * pane_keys reach a pane that is not an agent's (a shell): with nobody attached to the
 * operator's session it denies at once (`confirm_nobody`), else the user may deny it or
 * let it time out. Matched on the code, or on the host's words when the code is lost.
 */
export function typingRefusal(e: unknown): string | null {
  const { code, raw } = parseError(e);
  const kind =
    code === "confirm_nobody" || /nobody attached to confirm/i.test(raw)
      ? "nobody"
      : code === "confirm_timeout" || /waiting for the user's confirm/i.test(raw)
        ? "timeout"
        : code === "confirm_denied" || /denied by the user/i.test(raw)
          ? "denied"
          : null;
  if (kind === "nobody") return REFUSAL_NOBODY;
  if (kind === "timeout") return "Typing into a shell needs your OK in candi on the host: nobody answered it in time.";
  if (kind === "denied") return "Typing into this shell was denied on the host (candi confirm).";
  return null;
}

/**
 * What a `Terminal` reports (`onData`) as raw pty input for `pane_write` (0.53): as typed, with
 * the emulator's own answers to queries (device attributes, cursor position, focus, OSC colour
 * replies) left out, since the host's pane answers those itself.
 */
export function rawTerminalData(data: string): string {
  if (!data.includes("\x1b")) return data;
  let out = "";
  let i = 0;
  while (i < data.length) {
    const j = data.indexOf("\x1b", i);
    if (j < 0) {
      out += data.slice(i);
      break;
    }
    out += data.slice(i, j);
    const ans = ANSWER.exec(data.slice(j));
    if (ans) i = j + ans[0].length;
    else {
      out += "\x1b";
      i = j + 1;
    }
  }
  return out;
}

/** typingRefusal's text when no candi client is attached to answer the confirm. */
export const REFUSAL_NOBODY = "Typing into a shell needs your OK in candi on the host, and no candi is attached there.";

/** The candi session of a qualified pane id (`<session>/w1:p7`, 0.51 hosts), else null. */
export function paneSession(id: string | null | undefined): string | null {
  const i = id ? id.lastIndexOf("/") : -1;
  return id && i > 0 ? id.slice(0, i) : null;
}

/**
 * The refusal as the frame shows it: for "nobody attached", the way out spelled out
 * for this pane's session (checked on a real host: the old "attach candi there" left
 * the user guessing which session and what to press).
 */
export function refusalHelp(text: string, paneId: string | null | undefined): string {
  if (text !== REFUSAL_NOBODY) return text;
  const s = paneSession(paneId);
  const attach = s ? `run \`jonggrang attach --session ${s}\`` : "run `jonggrang attach` in the project's folder";
  return `${text} On the host ${attach}, type here again and press a (allow this kind) when candi asks.`;
}

/** Leaves focus mode (the one app shortcut kept while typing into a pane). */
export const LEAVE_FOCUS_KEY = "ctrl+shift+escape";

/**
 * Focus mode: the keystrokes bound over the app (and over a text input's own
 * editing keys) while typing into a pane, each with the pane_keys name it
 * sends: Ctrl+A..Z (Ctrl+C included; on Linux and Windows these are the app's
 * own mod+ shortcuts), Tab / Shift+Tab (so the focus never leaves), Esc (the
 * shell would go back; the controller reads Esc Esc as "leave") and, except
 * on macOS where Option types characters, Alt+A..Z. Tab, Shift+Tab and Esc are
 * bound on macOS too (the same keys, nothing of the app's is lost there).
 */
export function focusBindings(mac: boolean): [stroke: string, key: string][] {
  const out: [string, string][] = [
    ["tab", "tab"],
    ["shift+tab", "shift+tab"],
    // Esc too: the shell would take it (back / close); the controller reads Esc Esc as "leave".
    ["escape", "esc"],
  ];
  for (let i = 0; i < 26; i++) {
    const l = String.fromCharCode(97 + i);
    out.push([`ctrl+${l}`, `ctrl+${l}`]);
    if (!mac) out.push([`alt+${l}`, `alt+${l}`]);
  }
  return out;
}

/** Merges steps: adjacent texts join, a text followed by `enter` stays two steps (pane_send then keys). */
export function coalesce(steps: PaneInput[]): PaneInput[] {
  const out: PaneInput[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    if ("text" in s && prev && "text" in prev) out[out.length - 1] = { text: prev.text + s.text };
    else out.push(s);
  }
  return out;
}

/** "Stop worker-2? It is working on design-spec and loses its context." */
export function stopSpec(name: string, taskId: string | null | undefined, run: () => Promise<unknown>): ConfirmSpec {
  return {
    title: `Stop ${name}?`,
    message: taskId
      ? `It is working on ${taskId} and loses its context.`
      : "It loses its context.",
    confirmLabel: "Stop Agent",
    destructive: true,
    run: () => run(),
  };
}

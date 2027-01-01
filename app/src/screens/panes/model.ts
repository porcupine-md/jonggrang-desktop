// Pure helpers of the agent pane view: which pane an item shows, the agent
// and task behind it, the status phrase, and terminal input → pane actions.
// No UI here (tested through panes.test.tsx).
import { paneInRoot, type Agent, type Pane, type Store, type TaskSummary } from "../../store";
import { resolveAgentStatus, type AgentStatus, type ConfirmSpec } from "../../ui";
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
  "\x1b[3~": "delete",
  "\x1b[5~": "pageup",
  "\x1b[6~": "pagedown",
  "\x1b[Z": "shift+tab",
};

/**
 * Splits what a `Terminal` reports (`onData`) into literal text and named keys:
 * Return → `enter`, Esc, arrows, Tab, Backspace and `ctrl+<letter>`. Bracketed
 * pastes come through as text. With `valid` (the host's key names), a key it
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
      text += data.slice(i + 6, stop);
      i = end < 0 ? data.length : end + 6;
      continue;
    }
    const esc = Object.keys(ESCAPES).find((s) => data.startsWith(s, i));
    if (esc) {
      key(ESCAPES[esc], esc);
      i += esc.length;
      continue;
    }
    const c = data[i];
    const code = c.charCodeAt(0);
    if (c === "\r" || c === "\n") key("enter", c);
    else if (c === "\x1b") key("esc", c);
    else if (c === "\t") key("tab", c);
    else if (c === "\x7f" || c === "\b") key("backspace", c);
    else if (code > 0 && code < 27) key(`ctrl+${String.fromCharCode(code + 96)}`, c);
    else text += c;
    i += 1;
  }
  flush();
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

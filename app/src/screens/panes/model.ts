// Pure helpers of the agent pane view: which pane an item shows, the agent
// and task behind it, the status phrase, and terminal input → pane actions.
// No UI here (tested through panes.test.tsx).
import type { Agent, Pane, Store, TaskSummary } from "../../store";
import { resolveAgentStatus, type AgentStatus, type ConfirmSpec } from "../../ui";
import type { NavItem } from "../types";

/** The pane an agent item shows: its `pane` id, else the agent's pane, else a pane titled `name`. */
export function resolvePane(panes: Pane[], item: NavItem): Pane | null {
  if (item.kind !== "agent") return null;
  if (item.pane) {
    const byId = panes.find((p) => p.id === item.pane);
    if (byId) return byId;
  }
  return panes.find((p) => p.agent?.name === item.name) ?? panes.find((p) => !p.agent && p.title === item.name) ?? null;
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

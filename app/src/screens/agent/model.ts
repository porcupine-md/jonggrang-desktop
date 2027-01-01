// Pure helpers of the v4 agent workspace (design/v4-SPEC.md §3.1-3.2):
// transcript item classification and density, the per-agent tab memory,
// `@` mentions in the composer, and the changed-files stat of a task diff.
import { signal } from "nsh";
import type { AgentState, TranscriptItem } from "../../store";

export type WorkspaceTab = "conversation" | "terminal";
export type Density = "summary" | "normal" | "verbose";

/** Conversation | Terminal, remembered per agent for the app's lifetime. */
const tabs = signal<Record<string, WorkspaceTab>>({});
export const tabOf = (agent: string): WorkspaceTab => tabs()[agent] ?? "conversation";
export const setTabOf = (agent: string, tab: WorkspaceTab) => tabs.set({ ...tabs(), [agent]: tab });

/** The transcript density (⋯ menu), one for the app. */
export const density = signal<Density>("normal");
/** The right rail is shown (header toggle), one for the app. */
export const railOpen = signal(true);

export type ToolItem = Extract<TranscriptItem, { type: "tool" }>;

/** Which card a tool item draws as. */
export type ToolKind = "divider" | "message" | "edit" | "bash" | "tool";

/** Claude shows jonggrang's MCP tools as `jonggrang - task_next (MCP)`. */
export function toolKind(t: ToolItem): ToolKind {
  const n = t.name.toLowerCase();
  if (/task_next|lease_extend|lease_release|task_done|task_wait/.test(n)) return "divider";
  if (/link_send/.test(n)) return "message";
  if (/^(edit|write|update|multiedit)\b/.test(n)) return "edit";
  if (/^bash\b/.test(n)) return "bash";
  return "tool";
}

/** The verb of a tool card (`Read`, `Bash`, `mem_search`). */
export function toolVerb(t: ToolItem): string {
  const m = /^(?:[\w-]+\s+-\s+)?([\w.:-]+)/.exec(t.name.trim());
  return m ? m[1] : t.name;
}

export const toolFailed = (t: ToolItem): boolean => t.ok === false || (t.exit_code != null && t.exit_code !== 0);

/** The right-hand meta of a tool card: `212 lines`, `+24 −6`, `exit 1 · 6 failed · 4.1s`. */
export function toolMeta(t: ToolItem): string {
  const parts: string[] = [];
  if (t.exit_code != null) parts.push(`exit ${t.exit_code}`);
  const summary = summaryLine(t);
  if (t.exit_code != null && summary) parts.push(summary);
  if (t.added != null || t.removed != null) {
    const d: string[] = [];
    if (t.added) d.push(`+${t.added}`);
    if (t.removed) d.push(`−${t.removed}`);
    if (d.length) parts.push(d.join(" "));
  } else if (t.lines != null) parts.push(`${t.lines} lines`);
  if (t.elapsed) parts.push(t.elapsed);
  return parts.join(" · ");
}

/** A test runner's count line ("6 failed", "16 passed") from the output, if any. */
function summaryLine(t: ToolItem): string | null {
  for (let i = t.output.length - 1; i >= 0; i--) {
    const m = /(\d+)\s+failed/.exec(t.output[i]) ?? /(\d+)\s+passed/.exec(t.output[i]);
    if (m) return m[0];
  }
  return null;
}

/** The first line a divider shows: `Claimed task login-form.` */
export const dividerText = (t: ToolItem): string => (t.output.find((l) => l.trim()) ?? t.target ?? toolVerb(t)).trim();

/** A transcript item and what to draw it as after density; null hides it. */
export type Shown =
  | { kind: "user" | "assistant" | "divider" | "raw"; item: TranscriptItem; text: string }
  | { kind: "system"; item: TranscriptItem; title: string; text: string }
  | { kind: "tool"; item: ToolItem; tool: ToolKind; expanded: boolean; failed: boolean }
  | { kind: "status"; item: Extract<TranscriptItem, { type: "status" }> };

/**
 * What the Conversation shows: summary keeps prompts, replies, dividers,
 * messages and failures; normal adds one-line tool cards; verbose expands
 * every tool's output. Failed Bash is always expanded. Only the last status
 * line (the working spinner) is kept, and only while it says working.
 */
export function shownItems(items: TranscriptItem[], d: Density): Shown[] {
  const out: Shown[] = [];
  const lastStatus = [...items].reverse().find((i) => i.type === "status");
  for (const it of items) {
    const sys = it.type === "user" ? systemPrompt(it.text) : null;
    if (sys) out.push({ kind: "system", item: it, ...sys });
    else if (it.type === "user" || it.type === "assistant" || it.type === "raw") out.push({ kind: it.type, item: it, text: it.text });
    else if (it.type === "activity") {
      if (d !== "summary") out.push({ kind: "divider", item: it, text: it.text });
    } else if (it.type === "status") {
      if (it === lastStatus && it.working) out.push({ kind: "status", item: it });
    } else {
      const tool = toolKind(it);
      const failed = toolFailed(it);
      if (tool === "divider") {
        out.push({ kind: "divider", item: it, text: dividerText(it) });
        continue;
      }
      if (d === "summary" && tool !== "message" && !failed) continue;
      out.push({ kind: "tool", item: it, tool, failed, expanded: d === "verbose" || (failed && tool === "bash") });
    }
  }
  return out;
}

/**
 * Only raw blocks: the parser did not understand this harness's output. An empty transcript is not
 * that (the scrollback is not read yet, or the pane is blank).
 */
export const onlyRaw = (items: TranscriptItem[]): boolean => items.length > 0 && items.every((i) => i.type === "raw");

/**
 * A prompt jonggrang typed into the agent's pane (hooks, the board, the launch prompt), not the user:
 * its card title and body, else null. Claude Code draws these as `❯ …` like the user's own prompts.
 */
export function systemPrompt(text: string): { title: string; text: string } | null {
  const t = text.trim();
  const rest = (head: string) => t.slice(head.length).trim();
  let m = /^\[Link: (\d+) message\(s\) received\]/.exec(t);
  if (m) return { title: m[1] === "1" ? "1 message" : `${m[1]} messages`, text: rest(m[0]) };
  m = /^\[jonggrang\][^\n]*?:/.exec(t);
  if (m) return { title: m[0].slice(12, -1).trim() || "jonggrang", text: rest(m[0]) };
  if (/^<system-reminder>/.test(t)) return { title: "System", text: t.replace(/<\/?system-reminder>/g, "").trim() };
  if (/^▶ resume\b/.test(t)) return { title: "Resume", text: t.slice(1).trim() };
  if (/^Task [\w.-]+ \(.*\) passed its gate and awaits your review/s.test(t)) return { title: "Review request", text: t };
  if (/^You are [\w-]+, a \w+ (?:worker|lead|reviewer) in a jonggrang team/.test(t)) return { title: "Launch prompt", text: t };
  return null;
}

/** `@path` mentions in a draft, in order, without duplicates. */
export function mentionsOf(draft: string): string[] {
  const out: string[] = [];
  for (const m of draft.matchAll(/(?:^|\s)@([\w./*-]+)/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** The `@query` being typed at the end of the draft, or null. */
export function mentionQuery(draft: string): string | null {
  const m = /(?:^|\s)@([\w./-]*)$/.exec(draft);
  return m ? m[1] : null;
}

/** Replaces the trailing `@query` with `@path `. */
export const insertMention = (draft: string, path: string): string => draft.replace(/@([\w./-]*)$/, `@${path} `);

/** The `/command` being typed (the whole draft is one word after `/`), or null. */
export function slashQuery(draft: string): string | null {
  const m = /^\/([\w-]*)$/.exec(draft);
  return m ? m[1] : null;
}

/** Slash commands the harness's own prompt takes (typed into the pane). */
export const SLASH_COMMANDS: Record<string, string[]> = {
  claude: ["/clear", "/compact", "/context", "/cost", "/model", "/review"],
  pi: ["/clear", "/compact", "/model", "/session"],
};

/** One changed file of a task diff. */
export interface ChangedFile {
  path: string;
  /** M, A, D */
  status: string;
  added: number;
  removed: number;
}

/** Changed files with +/− from a unified diff (`diff(task)`). */
export function changedFiles(diff: string): ChangedFile[] {
  const out: ChangedFile[] = [];
  let cur: ChangedFile | null = null;
  for (const line of diff.split("\n")) {
    const head = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (head) {
      cur = { path: head[2], status: "M", added: 0, removed: 0 };
      out.push(cur);
    } else if (!cur) continue;
    else if (line.startsWith("new file")) cur.status = "A";
    else if (line.startsWith("deleted file")) cur.status = "D";
    else if (line.startsWith("+") && !line.startsWith("+++")) cur.added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) cur.removed += 1;
  }
  return out;
}

/** §2 pill of the header: label and tone. */
export const STATE_PILL: Record<AgentState, { label: string; tone: "amber" | "red" | "blue" | "neutral" | "violet" | "green" }> = {
  "needs-you": { label: "Needs you", tone: "amber" },
  failed: { label: "Failed", tone: "red" },
  blocked: { label: "Blocked", tone: "violet" },
  working: { label: "Working", tone: "blue" },
  idle: { label: "Idle", tone: "neutral" },
  done: { label: "Done", tone: "green" },
};

/** Tokens as the context meter writes them: 124k. */
export const kTokens = (n: number): string => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** The composer's context meter: bar fill (0..1), label, and a tooltip past 100 %.
 * The host's budget is wrong for 1M-context models (252k of a "200k" budget), so the
 * bar stops at full and the label says "100%+"; the tooltip keeps the raw numbers. */
export function contextMeter(used: number | null | undefined, tokens?: number | null): { fill: number; label: string; tip: string | null } | null {
  if (typeof used !== "number" || !Number.isFinite(used)) return null;
  const fill = Math.max(0, Math.min(1, used));
  const hasTokens = typeof tokens === "number" && used > 0;
  const raw = hasTokens ? `${kTokens(tokens!)} / ${kTokens(Math.round(tokens! / used))}` : `${Math.round(used * 100)}%`;
  if (used <= 1) return { fill, label: raw, tip: null };
  return { fill, label: "100%+", tip: hasTokens ? `host reports ${raw} budget` : `host reports ${raw} of its budget` };
}

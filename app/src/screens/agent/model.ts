// Pure helpers of the v4 agent workspace (design/v4-SPEC.md §3.1-3.2):
// transcript item classification and density, the per-agent tab memory,
// `@` mentions in the composer, and the changed-files stat of a task diff.
import { signal } from "nsh";
import type { AgentState, InputOption, NeedsInput, TranscriptItem } from "../../store";
import { isTrustPrompt } from "../../store/agentModel";
import type { IconName } from "../../ui";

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

/** The verb of a tool card (`Read`, `Bash`, `mem_search`): the host's `mcp__jonggrang__task_next` and
 * the screen's `jonggrang - task_next (MCP)` both give `task_next`. */
export function toolVerb(t: ToolItem): string {
  const n = t.name.trim();
  const mcp = /^mcp__[\w-]+?__([\w.:-]+)$/.exec(n);
  if (mcp) return mcp[1];
  const m = /^(?:[\w-]+\s+-\s+)?([\w.:-]+)/.exec(n);
  return m ? m[1] : n;
}

/** The line icon of a tool card (v5 §1.2). */
export function toolIcon(t: ToolItem): IconName {
  const v = toolVerb(t).toLowerCase();
  if (v === "read" || v === "notebookread") return "file-text";
  if (v === "write") return "file-plus";
  if (toolKind(t) === "edit" || v === "notebookedit") return "file-pen";
  if (toolKind(t) === "bash") return "square-terminal";
  if (v === "grep" || v === "glob" || v === "ls" || v.includes("search")) return "search";
  return "wrench";
}

/** One coloured part of a tool card's meta: `+24` green, `−6` red, the rest muted. */
export interface MetaPart {
  text: string;
  tone: "muted" | "green" | "red";
}

/** toolMeta in parts, so the +/− counts can be coloured. */
export function toolMetaParts(t: ToolItem): MetaPart[] {
  const out: MetaPart[] = [];
  const sep = () => out.length && out.push({ text: " · ", tone: "muted" });
  const plain = (text: string) => (sep(), out.push({ text, tone: "muted" }));
  if (t.exit_code != null) plain(`exit ${t.exit_code}`);
  const summary = summaryLine(t);
  if (t.exit_code != null && summary) plain(summary);
  if (t.added != null || t.removed != null) {
    if (t.added || t.removed) sep();
    if (t.added) out.push({ text: `+${t.added}`, tone: "green" });
    if (t.added && t.removed) out.push({ text: " ", tone: "muted" });
    if (t.removed) out.push({ text: `−${t.removed}`, tone: "red" });
  } else if (t.lines != null) plain(`${t.lines} lines`);
  if (t.elapsed) plain(t.elapsed);
  return out;
}

export const toolFailed = (t: ToolItem): boolean => t.ok === false || (t.exit_code != null && t.exit_code !== 0);

/** The right-hand meta of a tool card: `212 lines`, `+24 −6`, `exit 1 · 6 failed · 4.1s`. */
export const toolMeta = (t: ToolItem): string => toolMetaParts(t).map((p) => p.text).join("");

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
  | { kind: "system"; item: TranscriptItem; title: string; text: string; from?: string }
  | { kind: "tool"; item: ToolItem; tool: ToolKind; expanded: boolean; failed: boolean }
  | { kind: "command"; item: TranscriptItem; command: string; output: string; failed: boolean }
  | { kind: "status"; item: Extract<TranscriptItem, { type: "status" }> };

/** A harness slash command's tool item (`/model`, from the host's `<command-name>` XML or the
 * screen's `❯ /model opus` + `⎿ Set model to …`). */
export const isCommandTool = (t: ToolItem): boolean => t.name.startsWith("/");

/** A prompt that is one slash command (`/model opus`, `/clear`): the command line, else null. */
export function slashCommandText(text: string): string | null {
  const t = text.trim();
  return /^\/[a-z][\w:-]*(?: [^\n]*)?$/i.test(t) ? t : null;
}

/** The compact row of a slash command: `/model opus` and its output on one line. */
function commandShown(t: ToolItem): Shown {
  const command = [t.name === "/command" ? "" : t.name, t.target ?? ""].filter(Boolean).join(" ") || "command";
  return { kind: "command", item: t, command, output: t.output.join(" ").replace(/\s+/g, " ").trim(), failed: t.ok === false };
}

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
    const cmd = it.type === "user" ? slashCommandText(it.text) : null;
    const sys = it.type === "user" || (it.type === "activity" && /^\s*</.test(it.text)) ? systemPrompt(it.text) : null;
    if (cmd) out.push({ kind: "command", item: it, command: cmd, output: "", failed: false });
    else if (sys) out.push({ kind: "system", item: it, ...sys });
    else if (it.type === "raw" && isDiffBlock(it.text)) {
      if (d !== "summary") out.push({ kind: "tool", item: derived(it, () => diffTool(it))!, tool: "edit", failed: false, expanded: d === "verbose" });
    } else if (it.type === "user" || it.type === "assistant" || it.type === "raw") out.push({ kind: it.type, item: it, text: it.text });
    else if (it.type === "activity") {
      if (d === "summary") continue;
      const calls = derived(it, () => activityTool(it.text));
      if (calls) out.push({ kind: "tool", item: calls, tool: "tool", failed: false, expanded: d === "verbose" });
      else out.push({ kind: "divider", item: it, text: it.text });
    } else if (it.type === "status") {
      if (it === lastStatus && it.working) out.push({ kind: "status", item: it });
    } else {
      if (isCommandTool(it)) {
        out.push(commandShown(it));
        continue;
      }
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
 * Claude Code's collapsed rows ("Called jonggrang 3 times, ran 1 shell command") as one compact tool
 * card: `jonggrang · 3 calls`, the rest as its target. Null for any other activity line (a divider).
 * The calls themselves are not on screen (ctrl+o detail), so one card stands for the group.
 */
export function activityTool(text: string): ToolItem | null {
  const t = text.trim().replace(/[.…]+$/, "");
  const m = /^(Called|Ran|Read|Searched|Searching|Wrote|Edited|Listed|Reading|Running|Calling)\b(.*)$/i.exec(t);
  if (!m) return null;
  const parts = t.split(/,\s*|\s+and\s+/).filter(Boolean);
  const first = /^Call(?:ed|ing) ([\w.-]+)(?: (\d+) times?)?/i.exec(parts[0]);
  const word = m[1];
  const name = first ? first[1] : word[0].toUpperCase() + word.slice(1).toLowerCase();
  const n = first ? Number(first[2] ?? 1) : null;
  const rest = first ? parts.slice(1) : [parts[0].slice(word.length).trim(), ...parts.slice(1)].filter(Boolean);
  return {
    type: "tool",
    name,
    target: rest.join(", ") || null,
    output: [],
    elapsed: n != null ? `${n} call${n === 1 ? "" : "s"}` : null,
  };
}

/** A raw block that is diff output (`12 + foo`, `13 - bar` lines): drawn as a collapsed Edit card. */
export function isDiffBlock(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim());
  const diff = lines.filter((l) => /^\s*\d+\s*[+-] /.test(l)).length;
  return diff >= 2 && diff >= lines.length / 2;
}

function diffTool(it: Extract<TranscriptItem, { type: "raw" }>): ToolItem {
  const lines = it.text.replace(/\s+$/, "").split("\n");
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (/^\s*\d+\s*\+ /.test(l)) added++;
    else if (/^\s*\d+\s*- /.test(l)) removed++;
  }
  return { type: "tool", name: "Edit", target: null, output: lines, added, removed };
}

/** Cards derived from a store item keep one identity per item (the expansion is keyed on it). */
const derivedCache = new WeakMap<object, ToolItem | null>();
function derived(src: object, make: () => ToolItem | null): ToolItem | null {
  if (!derivedCache.has(src)) derivedCache.set(src, make());
  return derivedCache.get(src)!;
}

/** Raw blocks longer than this are capped, with a "Show all N lines" toggle. */
export const RAW_CAP = 12;

/**
 * Per-item expansion the user toggled (tool cards, capped raw blocks), keyed by the store's item
 * object so it survives re-renders of the list; `expandRev` makes readers reactive.
 */
const expandedMap = new WeakMap<object, boolean>();
const expandRev = signal(0);
export function isExpanded(item: object, fallback: boolean): boolean {
  expandRev();
  return expandedMap.get(item) ?? fallback;
}
export function toggleExpanded(item: object, fallback: boolean): void {
  expandedMap.set(item, !isExpanded(item, fallback));
  expandRev.set(expandRev() + 1);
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
  const xml = harnessXml(t);
  if (xml) return xml;
  if (/^▶ resume\b/.test(t)) return { title: "Resume", text: t.slice(1).trim() };
  if (/^Task [\w.-]+ \(.*\) passed its gate and awaits your review/s.test(t)) return { title: "Review request", text: t };
  if (/^You are [\w-]+, a \w+ (?:worker|lead|reviewer) in a jonggrang team/.test(t)) return { title: "Launch prompt", text: t };
  return null;
}

/**
 * A block of harness/system XML the harness put in the user's turn (Claude Code's
 * `<task-notification>`, `<command-name>`, `<local-command-stdout>` …): a system card, not a
 * "You" bubble. The title is the first tag in words; the body its `<summary>` (with the status),
 * else the text with the tags stripped.
 */
export function harnessXml(text: string): { title: string; text: string; from: string } | null {
  const t = text.trim();
  const open = /^<([a-z][\w-]*)(?:\s[^>]*)?>/i.exec(t);
  const close = /<\/([a-z][\w-]*)>$/i.exec(t);
  if (!open || !close) return null;
  const tag = open[1];
  const words = tag.replace(/[-_]+/g, " ");
  const title = words[0].toUpperCase() + words.slice(1);
  const inner = (name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(t)?.[1].trim() ?? null;
  const summary = inner("summary");
  const status = inner("status");
  const body = summary
    ? [summary, status && !summary.toLowerCase().includes(status.toLowerCase()) ? `(${status})` : null].filter(Boolean).join(" ")
    : t
        .replace(/<\/?[a-z][\w-]*(?:\s[^>]*)?>/gi, "\n")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join("\n");
  return { title, text: body, from: "system" };
}

// ------------------------------------------------------------------ markdown

/** A run of inline text: plain, **bold**, or `code`. */
export interface MdSpan {
  text: string;
  bold?: boolean;
  code?: boolean;
}

/** A block of assistant markdown. */
export type MdBlock =
  | { type: "heading"; level: number; spans: MdSpan[] }
  | { type: "para"; spans: MdSpan[] }
  | { type: "list"; ordered: boolean; items: { marker: string; spans: MdSpan[] }[] }
  | { type: "code"; lang: string | null; text: string };

/** Inline markdown: `code` first (its text is literal), then **bold** / __bold__. */
export function mdSpans(text: string): MdSpan[] {
  const out: MdSpan[] = [];
  const push = (sp: MdSpan) => {
    if (!sp.text) return;
    const last = out[out.length - 1];
    if (last && !last.bold && !last.code && !sp.bold && !sp.code) last.text += sp.text;
    else out.push(sp);
  };
  const parts = text.split(/(`[^`\n]+`)/);
  for (const part of parts) {
    if (/^`[^`\n]+`$/.test(part)) {
      push({ text: part.slice(1, -1), code: true });
      continue;
    }
    for (const b of part.split(/(\*\*[^*\n]+?\*\*|__[^_\n]+?__)/)) {
      if (/^(\*\*|__).+\1$/.test(b)) push({ text: b.slice(2, -2), bold: true });
      else push({ text: b });
    }
  }
  return out;
}

const LIST_ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;

/** Assistant text as blocks: `#` headings, `-`/`1.` lists, ``` fences (mono), paragraphs. */
export function markdownBlocks(text: string): MdBlock[] {
  const out: MdBlock[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: "para", spans: mdSpans(para.join("\n")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i])) body.push(lines[i++]);
      out.push({ type: "code", lang: fence[2] || null, text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      out.push({ type: "heading", level: h[1].length, spans: mdSpans(h[2]) });
      continue;
    }
    const li = LIST_ITEM.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const marker = ordered ? li[2].replace(")", ".") : "•";
      const last = out[out.length - 1];
      const item = { marker: li[1].length >= 2 && !ordered ? "◦" : marker, spans: mdSpans(li[3]) };
      if (last && last.type === "list" && last.ordered === ordered) last.items.push(item);
      else out.push({ type: "list", ordered, items: [item] });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // A wrapped list item's continuation line joins that item.
    const last = out[out.length - 1];
    if (!para.length && last && last.type === "list" && /^\s{2,}\S/.test(line)) {
      const it = last.items[last.items.length - 1];
      it.spans = mdSpans(`${it.spans.map((x) => (x.code ? `\`${x.text}\`` : x.bold ? `**${x.text}**` : x.text)).join("")} ${line.trim()}`);
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/** The text has markdown worth rendering (else it is drawn as one plain paragraph). */
export const hasMarkdown = (text: string): boolean => /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s|```|~~~)|`[^`\n]+`|\*\*[^*\n]+\*\*/.test(text);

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

// ------------------------------------------------------------------ model

/** "Set model to Opus 5.5 and saved as your default…" / "Kept model as Sonnet (claude-…)": the model. */
export function modelFromOutput(text: string): string | null {
  const m = /\b(?:Set model to|Kept model as)\s+([^\n]+)/i.exec(text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ""));
  if (!m) return null;
  const name = m[1]
    .replace(/\s+and saved\b.*$/i, "")
    .replace(/\s*\([^)]*\)?\s*$/, "")
    .replace(/[.…\s]+$/, "")
    .replace(/\*\*/g, "")
    .trim();
  return name || null;
}

/** The last `/model` switch the transcript shows (newest first), and how many it shows in all
 * (a new one since a pick confirms it). */
export function modelSwitchOf(items: readonly TranscriptItem[]): { model: string | null; count: number } {
  let model: string | null = null;
  let count = 0;
  for (const it of items) {
    const text = it.type === "tool" ? (isCommandTool(it) ? it.output.join("\n") : "") : it.type === "raw" || it.type === "activity" ? it.text : "";
    const m = text ? modelFromOutput(text) : null;
    if (m) {
      model = m;
      count++;
    }
  }
  return { model, count };
}

/** A model as people name it: `claude-opus-5-5` → "Opus 5.5", `haiku` → "Haiku", "Opus 5.5" as is. */
export function friendlyModel(model: string): string {
  const s = model.trim();
  const id = /^(?:claude-)?(opus|sonnet|haiku)(?:-(\d+)(?:-(\d{1,2}))?)?(?:-\d{8})?(\[1m\])?$/i.exec(s);
  if (id) {
    const fam = id[1][0].toUpperCase() + id[1].slice(1).toLowerCase();
    const ver = id[2] ? ` ${id[2]}${id[3] ? `.${id[3]}` : ""}` : "";
    return `${fam}${ver}${id[4] ? " (1M)" : ""}`;
  }
  return s;
}

/** The context window a model counts as 100 % when the host gives no budget: 1M for `[1m]`
 * models, 200k for other Claude models; null when unknown. */
export function modelBudget(model: string | null | undefined): number | null {
  if (!model) return null;
  if (/\[1m\]|\b1m\b|1m context/i.test(model)) return 1_000_000;
  if (/opus|sonnet|haiku|claude/i.test(model)) return 200_000;
  return null;
}

/** The model picker's item `alias` is the model shown (`opus` ticks "Opus 5.5"). */
export const modelMatches = (shown: string, alias: string): boolean => shown.toLowerCase().includes(alias.toLowerCase());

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

// ---------------------------------------------------------------- approval prompts (v6 F6, F7)

/** An MCP tool as the bridge names it ("jonggrang · task_done"): shown without a `$`. */
export const isMcpCommand = (c: string | null | undefined): boolean => !!c && /^\S+ · \S+$/.test(c);

/** `jonggrang · task_add` → { server: "jonggrang", tool: "task_add" }; the host's
 * `mcp__jonggrang__task_add` too. Null for anything else. */
export function mcpToolOf(c: string | null | undefined): { server: string; tool: string } | null {
  if (!c) return null;
  const m = /^(\S+) · (\S+)$/.exec(c.trim()) ?? /^mcp__([\w-]+?)__([\w.:-]+)$/.exec(c.trim());
  return m ? { server: m[1], tool: m[2] } : null;
}

/** The host's notification text ("Claude needs your permission") stands in for the command until
 * the screen is parsed: never shown as the command. */
const PLACEHOLDER = /^(claude( code)?|\S+) needs your (permission|approval)/i;

/** A permission prompt whose command is not read yet (no command, or only the host's placeholder):
 * the card says "Reading prompt…" and offers only Allow once and Deny. */
export function isReadingPrompt(n: NeedsInput | null | undefined): boolean {
  if (!n || n.kind !== "permission" || isTrustPrompt(n)) return false;
  const c = (n.command ?? "").trim();
  return !c || PLACEHOLDER.test(c);
}

/** An MCP prompt's arguments (the bridge's reason, one `key: value` per line; a key alone on its
 * line takes the lines under it) as a map, quotes dropped. */
export function toolArgs(reason: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  let key: string | null = null;
  for (const line of (reason ?? "").split("\n")) {
    // Inline arguments (`id: "x", commit: true`) come on one line.
    const parts = /^\w+:\s/.test(line) && /",\s*\w+:\s/.test(line) ? line.split(/(?<=["\]\w]),\s*(?=\w+:\s)/) : [line];
    for (const part of parts) {
      const m = /^(\w+):(?:\s+(.*))?$/.exec(part.trim());
      if (m) {
        key = m[1];
        out[key] = m[2] ?? "";
      } else if (key) out[key] = out[key] ? `${out[key]} ${part.trim()}` : part.trim();
    }
  }
  for (const k of Object.keys(out)) out[k] = out[k].trim().replace(/^"(.*)"$/s, "$1");
  return out;
}

const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const quoted = (s: string | undefined) => (s ? `“${clip(s)}”` : "");

/** What a jonggrang tool does, after "<agent> wants to": "add task “Create tally.py”",
 * "message lead". Other MCP tools: "use <server> <tool>". */
export function toolSentence(server: string, tool: string, a: Record<string, string> = {}): string {
  if (server === "jonggrang") {
    const task = a.id ?? a.task ?? a.on;
    switch (tool) {
      case "task_add":
        return `add task ${quoted(a.title) || quoted(a.id) || ""}`.trim();
      case "task_next":
        return "claim the next task";
      case "task_current":
        return "check its current task";
      case "task_done":
        return task ? `finish task ${task}` : "finish its task";
      case "task_wait":
        return `wait for ${a.on ?? a.path ?? "another task"}`;
      case "task_block":
        return "mark its task blocked";
      case "task_handoff":
        return "hand off its task";
      case "task_split":
        return "split its task";
      case "task_note":
        return "write a checkpoint note";
      case "task_list":
        return "list the tasks";
      case "task_get":
        return task ? `read task ${task}` : "read a task";
      case "task_cancel":
        return task ? `cancel task ${task}` : "cancel a task";
      case "link_send":
        return a.to === "*" ? "message every agent" : `message ${a.to || "an agent"}`;
      case "link_inbox":
        return "read its messages";
      case "link_list":
        return "list the agents";
      case "lease_list":
        return "list the leases";
      case "lease_extend":
        return a.glob ? `lease ${a.glob}` : "extend its lease";
      case "lease_release":
        return a.glob ? `release ${a.glob}` : "release a lease";
      case "lease_request":
        return a.path ? `ask for ${a.path}` : "ask for a leased file";
      case "lease_requests":
        return "list lease requests";
      case "mem_search":
        return a.query ? `search memory for ${quoted(a.query)}` : "search project memory";
      case "mem_get":
        return "read a memory note";
      case "mem_add":
        return a.title ? `record ${quoted(a.title)}` : "record a learning";
      case "heartbeat":
        return "report its context use";
      case "review_next":
        return "take the next review";
      case "review_approve":
        return task ? `approve ${task}` : "approve a review";
      case "review_reject":
        return task ? `reject ${task}` : "reject a review";
      case "agent_add":
        return "add an agent";
      case "agent_stop":
        return a.agent ? `stop ${a.agent}` : "stop an agent";
    }
  }
  return `use ${server} ${tool}`;
}

/** The card's title after the agent's name: "wants to message lead", "wants to run a command". */
export function promptVerb(n: NeedsInput): string {
  if (isTrustPrompt(n)) return "asks to trust this folder";
  if (n.kind === "permission") {
    if (isReadingPrompt(n)) return "needs your permission";
    const mcp = mcpToolOf(n.command);
    if (mcp) return `wants to ${toolSentence(mcp.server, mcp.tool, toolArgs(n.reason))}`;
    return /file/i.test(n.title) ? "wants to edit a file" : "wants to run a command";
  }
  return n.kind === "yes_no" ? "asks" : "asks you";
}

/** The card's command line: `$ cmd` for a shell command, the tool name for an MCP tool,
 * "Reading prompt…" while the screen is not read. */
export function commandLine(n: NeedsInput): string {
  if (isReadingPrompt(n)) return "Reading prompt…";
  if (n.kind === "permission" && n.command) return isMcpCommand(n.command) || /file/i.test(n.title) ? n.command : `$ ${n.command}`;
  return n.command ?? n.question;
}

/** The card's line under the command: an MCP tool's arguments (link_send's message), else the reason. */
export function promptDetail(n: NeedsInput): string | null {
  if (isReadingPrompt(n)) return null;
  if (n.kind === "permission" && !n.reason) return n.question && !/^do you want/i.test(n.question) ? n.question : null;
  return n.reason ?? null;
}

/** What "don't ask again" adds, from Claude's option label: ["printf *", "wc *"] for "Yes, and
 * don't ask again for printf *, wc * and cat * commands in /x"; [] when the label names nothing. */
export function allowTargets(label: string): string[] {
  const l = label.replace(/’/g, "'").replace(/\s+/g, " ").trim();
  const m = /don't ask again for:?\s+(.+?)(?:\s+commands)?(?:\s+in\s+\S.*)?$/i.exec(l);
  if (!m) return [];
  return m[1]
    .split(/,\s*|\s+and\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** An option as a button: short label, key hint, role. `allows` is what Always allow adds, in full. */
export interface AnswerButton {
  key: string;
  label: string;
  hint: string;
  role: "deny" | "once" | "other";
  allows?: string[];
}

const isDenyOption = (o: InputOption) => /^no\b/i.test(o.label) || o.key.toLowerCase() === "escape" || o.key === "n";
const short = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A short button label for an option (v6 F6: Allow once · Always allow … · Auto mode · Deny). */
export function shortLabel(label: string, n: NeedsInput): string {
  // Claude writes "don’t" with a curly apostrophe and adds " · auto mode handles …" explanations.
  const l = label.replace(/\s*\(.*?\)\s*$/, "").replace(/’/g, "'").split(" · ")[0].trim();
  // v6 F3: the trust card reads "Trust this folder / Exit".
  if (isTrustPrompt(n) && /^yes\b/i.test(l)) return "Trust this folder";
  if (n.kind !== "permission") return l;
  if (/^yes\.?$/i.test(l)) return "Allow once";
  const mode = /^yes,? and (?:switch to |enable |turn on )?(.+?) mode\b/i.exec(l);
  if (mode) return `${mode[1][0].toUpperCase()}${mode[1].slice(1)} mode`;
  if (/session/i.test(l)) return "Allow for session";
  if (/don't ask again|always/i.test(l)) {
    const mcp = optionNamesTool(label, n.command) ? mcpToolOf(n.command) : null;
    if (mcp) return `Always allow ${mcp.tool}`;
    const t = allowTargets(l);
    if (t.length === 1) return `Always allow ${short(t[0])}`;
    if (t.length > 1) return `Always allow ${short(t[0], 16)} +${t.length - 1}`;
    return "Always allow";
  }
  return l;
}

/** The card's buttons from the prompt's options: Deny first, then the rest with the first yes last
 * (amber). One button per key, and key caps never repeat. While the prompt is being read only
 * Allow once and Deny show. */
export function answerButtons(n: NeedsInput): AnswerButton[] {
  const deny: AnswerButton[] = [];
  const rest: AnswerButton[] = [];
  const keys = new Set<string>();
  const hints = new Set<string>();
  const reading = isReadingPrompt(n);
  n.options.forEach((o, i) => {
    if (keys.has(o.key)) return;
    keys.add(o.key);
    const escHint = /\(esc\)/i.test(o.label) || o.key.toLowerCase() === "escape";
    // A cursor list's answer is several keys ("down enter"): its cap is the row number.
    let hint = escHint ? "esc" : o.key.includes(" ") || o.key === "enter" ? String(i + 1) : o.key;
    if (hints.has(hint)) hint = String(i + 1);
    hints.add(hint);
    if (isDenyOption(o)) {
      deny.push({ key: escHint ? "Escape" : o.key, label: isTrustPrompt(n) ? "Exit" : n.kind === "permission" ? "Deny" : "No", hint, role: "deny" });
      return;
    }
    if (reading && rest.length > 0) return;
    const label = shortLabel(o.label, n);
    const allows = /^always allow/i.test(label) ? (optionNamesTool(o.label, n.command) ? [`${n.command}`] : allowTargets(o.label)) : [];
    rest.push({ key: o.key, label, hint, role: "other", ...(allows.length ? { allows } : {}) });
  });
  // Claude's permission box denies with esc whatever row number its "No" has.
  if (n.kind === "permission" && !isTrustPrompt(n)) for (const d of deny) if (d.hint !== "esc") Object.assign(d, { key: "Escape", hint: "esc" });
  if (rest.length) rest[0].role = "once";
  return [...deny, ...rest.reverse()];
}

/** The key of a prompt's "Always allow" answer, else null. */
export const alwaysAllowKey = (n: NeedsInput): string | null => answerButtons(n).find((b) => /^always allow/i.test(b.label))?.key ?? null;

/** The MCP tool an option's "don't ask again" names: "Yes, and don't ask again for jonggrang —
 * Task Add commands in /x" and (older) "… for jonggrang - task_add commands …" both give
 * { server: "jonggrang", tool: "task_add" }. Null when the label names no MCP tool. */
export function optionTool(label: string): { server: string; tool: string } | null {
  const l = label.replace(/’/g, "'").replace(/\s+/g, " ").trim();
  const m = /don't ask again for:?\s+(\S+)\s+[-—–]\s+(.+?)\s+commands\b/i.exec(l);
  if (!m) return null;
  const tool = m[2].replace(/\(.*$/, "").trim().split(/\s+/).join("_").toLowerCase();
  return tool ? { server: m[1], tool } : null;
}

const sameTool = (a: { server: string; tool: string } | null, b: { server: string; tool: string } | null): boolean =>
  !!a && !!b && a.server === b.server && a.tool === b.tool;

/** The option's label names the same MCP tool as the prompt's command. */
export const optionNamesTool = (label: string, command: string | null | undefined): boolean => sameTool(optionTool(label), mcpToolOf(command));

/** The key that always allows this jonggrang tool, or null when the prompt is not safely one
 * (v6 review). The bridge reads an MCP box by its structure, and on top of that: the option must
 * name the same tool ("… don't ask again for jonggrang — Task Add commands …"; on a Bash box key
 * 2 allows a shell command), and where the host names the prompt's tool (0.51 `needs_input.tool`,
 * `mcp__jonggrang__task_add`) it must agree. No fallback to Allow once: a prompt that fails any
 * check is left for the human. */
export function jonggrangAllowKey(n: NeedsInput | null | undefined, hostTool?: string | null): string | null {
  if (!n || n.kind !== "permission" || isReadingPrompt(n)) return null;
  const t = mcpToolOf(n.command);
  if (t?.server !== "jonggrang") return null;
  if (hostTool && !sameTool(mcpToolOf(hostTool), t)) return null;
  return n.options.find((o) => sameTool(optionTool(o.label), t))?.key ?? null;
}

/** A jonggrang tool's permission prompt, read off the screen (the one "Always allow jonggrang
 * tools" answers by itself): it has an option that always allows that same tool. */
export const isJonggrangToolPrompt = (n: NeedsInput | null | undefined, hostTool?: string | null): boolean => jonggrangAllowKey(n, hostTool) !== null;

// v4 attention inbox (design/v4-SPEC.md §3.5): the pure parts over the store's
// attention items (store/agentModel.ts attentionItemsOf): segments and counts,
// the approval buttons of a permission prompt, the failing lines of a gate log,
// locally dismissed items (E) and the keyboard map. nsh tests have no key API,
// so the keys are a pure function the screen and the tests share.
import type { AttentionItem, AttentionSection, InputOption, NeedsInput } from "../../store";
import { answerButtons, promptVerb } from "../agent/model";

// ---------------------------------------------------------------- segments

export type Segment = "all" | "needs-you" | "reviews" | "failed";
export const SEGMENTS: { id: Segment; label: string }[] = [
  { id: "all", label: "All" },
  { id: "needs-you", label: "Needs you" },
  { id: "reviews", label: "Reviews" },
  { id: "failed", label: "Failed" },
];

export const SECTION_LABEL: Record<AttentionSection, string> = {
  "needs-you": "NEEDS YOU",
  reviews: "REVIEWS WAITING FOR YOU",
  failed: "FAILED GATES",
  done: "DONE · UNREAD",
};

/** The items a segment shows ("All" keeps done · unread). */
export function inSegment(items: AttentionItem[], seg: Segment): AttentionItem[] {
  return seg === "all" ? items : items.filter((x) => x.section === seg);
}

export interface InboxCounts {
  all: number;
  needsYou: number;
  reviews: number;
  failed: number;
  done: number;
}

export function countsOf(items: AttentionItem[]): InboxCounts {
  const n = (s: AttentionSection) => items.filter((x) => x.section === s).length;
  return { all: items.length, needsYou: n("needs-you"), reviews: n("reviews"), failed: n("failed"), done: n("done") };
}

export const segmentCount = (c: InboxCounts, seg: Segment): number =>
  seg === "all" ? c.all : seg === "needs-you" ? c.needsYou : seg === "reviews" ? c.reviews : c.failed;

/** `4 need you · 2 done unread` (the header's subtitle). */
export function headerLine(c: InboxCounts): string {
  const parts: string[] = [];
  if (c.needsYou > 0) parts.push(`${c.needsYou} need you`);
  if (c.reviews > 0) parts.push(`${c.reviews} to review`);
  if (c.failed > 0) parts.push(`${c.failed} failed`);
  if (c.done > 0) parts.push(`${c.done} done unread`);
  return parts.length ? parts.join(" · ") : "Nothing needs you";
}

// ---------------------------------------------------------------- dismissed (E)

/** Drops dismissed ids whose item is gone: an item that comes back (a new cause) shows again. */
export function pruneDismissed(dismissed: string[], items: AttentionItem[]): string[] {
  const live = new Set(items.map((x) => x.id));
  return dismissed.filter((id) => live.has(id));
}

export const visibleItems = (items: AttentionItem[], dismissed: string[]): AttentionItem[] =>
  items.filter((x) => !dismissed.includes(x.id));

// ---------------------------------------------------------------- kind pill

export type PillTone = "amber" | "red" | "blue" | "neutral";

export function kindPill(it: AttentionItem, failedTests: number | null = null): { label: string; tone: PillTone } {
  switch (it.kind) {
    case "permission":
      return { label: "Permission", tone: "amber" };
    case "question":
    case "yes_no":
      return { label: "Question", tone: "amber" };
    case "confirm":
      return { label: "Host confirm", tone: "amber" };
    case "lease":
      return { label: "Lease", tone: "amber" };
    case "review":
      return { label: it.lanes?.length ? `Review · ${it.lanes.join(", ")} lane` : "Review", tone: "blue" };
    case "failed":
      return { label: failedTests ? `Failed · ${failedTests} test${failedTests === 1 ? "" : "s"}` : "Failed", tone: "red" };
    case "done":
      return { label: "Done", tone: "neutral" };
  }
}

// ---------------------------------------------------------------- prompt buttons

export interface PromptButton {
  /** What `store.approve(agent, key)` sends: "1", "y", "Escape". */
  key: string;
  label: string;
  /** The key cap beside the label: "1", "esc". */
  hint: string;
  /** v5 §1.3 button styles: Deny danger (left), Always allow ghost, the other choices
   * outline, the final Allow amber. */
  kind: "danger" | "ghost" | "outline" | "attention";
  /** What Always allow adds, in full. */
  allows?: string[];
}

/**
 * The approval card's buttons for a permission / yes-no prompt: the workspace card's buttons
 * (agent/model.ts answerButtons: one set of labels and key caps for both cards) as Inbox button
 * kinds: Deny danger (esc), Always allow ghost, the other choices outline, Allow once amber, last.
 * Empty when the prompt offers no options (the card shows Open agent only; never invented keys).
 */
export function promptButtons(n: NeedsInput | null | undefined): PromptButton[] {
  if (!n || n.options.length === 0) return [];
  return answerButtons(n).map((b) => ({
    key: b.key,
    label: n.kind === "yes_no" && b.role !== "deny" && /^y(es)?$/i.test(b.label) ? "Yes" : b.label,
    hint: b.hint,
    kind: b.role === "deny" ? "danger" : b.role === "once" ? "attention" : /^always/i.test(b.label) ? "ghost" : "outline",
    ...(b.allows ? { allows: b.allows } : {}),
  }));
}

/** The header line of an item after the agent's name: a prompt names what it asks
 * ("wants to message lead", "needs your permission" while it is read), else the store's verb. */
export function itemVerb(it: AttentionItem): string {
  const n = it.needsInput;
  return n && (it.kind === "permission" || it.kind === "question" || it.kind === "yes_no") ? promptVerb(n) : it.verb;
}

/** Quick-reply chips of a question: its offered choices (none: the reply field only). */
export function quickReplies(n: NeedsInput | null | undefined): InputOption[] {
  return n?.kind === "question" ? n.options : [];
}

/** The key digit `d` (1 / 2 / 3) answers with on `it`, or null when it answers nothing. */
export function digitAnswer(it: AttentionItem | null | undefined, d: string): string | null {
  const n = it?.needsInput;
  if (!n || n.options.length === 0) return null;
  const exact = n.options.find((o) => o.key === d);
  if (exact) return exact.key;
  // y/n prompts: 1 = the first option, 2 = the second.
  const i = Number(d) - 1;
  return n.kind === "yes_no" && i >= 0 && i < n.options.length ? n.options[i].key : null;
}

// ---------------------------------------------------------------- answer target

/** The identity of a prompt box: what it asks and offers (not its cursor or redraws). Null: no prompt. */
export function promptId(n: NeedsInput | null | undefined): string | null {
  if (!n) return null;
  return [n.kind, n.title, n.question, n.command ?? "", n.prompt ?? "", ...n.options.map((o) => `${o.key}=${o.label}`)].join("\u241f");
}

/**
 * The Inbox row of an item: one per prompt, the same from every source. A prompt is its agent, its
 * pane and what it asks to run (or asks): the host's report and the screen's parse of one box
 * differ in title, detail and option labels, and a box that gains its screen labels must stay the
 * same row (v6 F4: a second, "different" card for one prompt). Not a prompt: the item's id.
 */
export function rowKeyOf(it: Pick<AttentionItem, "id" | "agent" | "pane" | "needsInput">): string {
  const n = it.needsInput;
  if (!n) return it.id;
  const what = (n.command || n.question || n.title || "").replace(/\s+/g, " ").trim();
  return `prompt:${it.agent ?? ""}@${it.pane ?? ""}#${what}`;
}

/** The items without those answered from the app (row keys): an answered card leaves at once. */
export const unanswered = (items: AttentionItem[], answered: readonly string[]): AttentionItem[] =>
  answered.length === 0 ? items : items.filter((x) => !answered.includes(rowKeyOf(x)));

/** What an answer button carries: the agent it was drawn for and that agent's prompt then. */
export interface AnswerTarget {
  agent: string;
  prompt: string;
}

export const answerTarget = (it: AttentionItem | null | undefined): AnswerTarget | null => {
  const p = promptId(it?.needsInput);
  return it?.agent && p ? { agent: it.agent, prompt: p } : null;
};

/** Whether an answer may go out: null when `live` (the agent's prompt now) is still the one the
 * button was drawn for, else the short notice to show instead. It is never sent elsewhere. */
export function answerRefusal(target: AnswerTarget | null, live: NeedsInput | null | undefined): string | null {
  if (!target) return "That prompt is gone: nothing was sent.";
  const now = promptId(live);
  if (now === target.prompt) return null;
  return now ? `${target.agent} is asking something else now: nothing was sent. Check the new prompt.` : `${target.agent}'s prompt is gone: nothing was sent.`;
}

// ---------------------------------------------------------------- gate log

export interface GateFailure {
  /** The gate command (the log's first `$ …` line), or null. */
  command: string | null;
  /** The failing lines (at most `max`). */
  lines: string[];
  /** The summary line ("Tests: 1 failed, 41 passed"), when there is one. */
  summary: string | null;
  /** How many tests failed, when the summary says. */
  failedTests: number | null;
}

const FAIL_LINE = /\b(FAIL(ED)?|ERROR|error(\[|:)|panicked|assert|expected|✗|✕)|^\s*●/;
const SUMMARY_LINE = /^(test result:|Tests?:|\s*\d+ (failed|passing)|FAILED\. )/i;

/** The gate command and the failing lines of a gate log (gate_log's text). */
export function gateFailure(text: string | null | undefined, max = 6): GateFailure {
  const all = (text ?? "").split("\n").map((l) => l.replace(/\s+$/, ""));
  const cmdLine = all.find((l) => l.startsWith("$ "));
  const command = cmdLine ? cmdLine.slice(2) : null;
  const summaryLine = [...all].reverse().find((l) => SUMMARY_LINE.test(l)) ?? null;
  const failing = all.filter((l) => l !== cmdLine && l !== summaryLine && l.trim() !== "" && FAIL_LINE.test(l) && !/^gate failed/i.test(l));
  const m = summaryLine?.match(/(\d+)\s+failed/i);
  return { command, lines: failing.slice(-max), summary: summaryLine, failedTests: m ? Number(m[1]) : null };
}

/** The prompt "Send failure to <agent>" sends. */
export function failureMessage(task: string | null, f: GateFailure): string {
  const head = task ? `The gate of ${task} failed` : "Your gate failed";
  const body = [f.command ? `$ ${f.command}` : null, ...f.lines, f.summary].filter(Boolean).join("\n");
  return body ? `${head}:\n${body}\nFix it and run the gate again.` : `${head}. Read the gate log, fix it and run the gate again.`;
}

// ---------------------------------------------------------------- keys

export type InboxKeyAction =
  | { type: "move"; by: 1 | -1 }
  | { type: "open" }
  | { type: "approve-review" }
  | { type: "dismiss" }
  | { type: "answer"; digit: string }
  | { type: "deny" }
  | { type: "retry" }
  | { type: "next-needs-you" };

export interface KeyInput {
  key: string;
  modifiers?: { shift?: boolean; control?: boolean; alt?: boolean; meta?: boolean; platform?: boolean };
}

/** J / K move, ⏎ open, ⌘⏎ approve a review, E done, 1 / 2 / 3 answer, esc deny, R retry, ⌥⌘A next needs-you. */
export function inboxKey(e: KeyInput): InboxKeyAction | null {
  const m = e.modifiers ?? {};
  const cmd = !!(m.platform || m.meta || m.control);
  const k = e.key;
  if (cmd && m.alt && (k === "a" || k === "A" || k === "å")) return { type: "next-needs-you" };
  if (k === "Enter") return cmd ? { type: "approve-review" } : m.shift ? null : { type: "open" };
  if (cmd || m.alt) return null;
  switch (k) {
    case "j":
    case "J":
    case "ArrowDown":
      return { type: "move", by: 1 };
    case "k":
    case "K":
    case "ArrowUp":
      return { type: "move", by: -1 };
    case "e":
    case "E":
      return { type: "dismiss" };
    case "1":
    case "2":
    case "3":
      return { type: "answer", digit: k };
    case "Escape":
      return { type: "deny" };
    case "r":
    case "R":
      return { type: "retry" };
  }
  return null;
}

/** The focused index after moving `by` (clamped; -1 on an empty list). */
export function moveFocus(ids: string[], current: string | null, by: number): string | null {
  if (ids.length === 0) return null;
  const i = current ? ids.indexOf(current) : -1;
  const next = i < 0 ? (by > 0 ? 0 : ids.length - 1) : Math.min(ids.length - 1, Math.max(0, i + by));
  return ids[next];
}

/** The id the screen focuses: the user's pick while it lasts, else the first item. */
export function focusedId(ids: string[], picked: string | null): string | null {
  return picked && ids.includes(picked) ? picked : (ids[0] ?? null);
}

/** The next needs-you item after `current` (wraps), for ⌥⌘A. */
export function nextNeedsYou(items: AttentionItem[], current: string | null): string | null {
  const ny = items.filter((x) => x.section === "needs-you").map((x) => x.id);
  if (ny.length === 0) return null;
  const i = current ? ny.indexOf(current) : -1;
  return ny[(i + 1) % ny.length];
}

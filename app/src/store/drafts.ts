// What the user typed or sent that must outlive a screen (v6 F1, F11, F12). Screens mount
// and unmount as the user moves around: a draft in a component signal was lost when the
// user left the Board, although it was never sent. These live here, app-wide and in memory
// (a quit still drops them), keyed by where the text was typed and for whom.
//
//   draftKey("board-goal", project)          the empty board's goal box
//   draftKey("composer", project, "lead")    a composer addressed to the lead
//
// `delivered` keeps a prompt the agent has but has not started yet ("Delivered · runs
// after the current turn", F11). `goalSent` remembers that the goal went to the lead, so
// the board shows the lead planning until its tasks arrive (F12).
import { signal } from "nsh";

/** The key of one draft: the place it is typed in, then the project and the target. */
export function draftKey(place: string, ...parts: (string | null | undefined)[]): string {
  return [place, ...parts.map((p) => p ?? "")].join("\u0000");
}

const drafts = signal<Record<string, string>>({});

/** The draft under `key` ("" when none). Reactive. */
export function draftOf(key: string): string {
  return drafts()[key] ?? "";
}

/** Keeps `text` under `key`; an empty text drops it. */
export function setDraft(key: string, text: string): void {
  const cur = drafts();
  if ((cur[key] ?? "") === text) return;
  const next = { ...cur };
  if (text) next[key] = text;
  else delete next[key];
  drafts.set(next);
}

export function clearDraft(key: string): void {
  setDraft(key, "");
}

// ------------------------------------------------------------------ delivered prompts

/** A prompt the host handed to a busy agent: it runs after the agent's current turn. */
export interface DeliveredPrompt {
  agent: string;
  text: string;
  /** Epoch ms it was delivered. */
  at: number;
}

/** A delivered chip never outlives this (the transcript normally clears it much sooner). */
export const DELIVERED_MAX_MS = 10 * 60 * 1000;

const delivered = signal<Record<string, DeliveredPrompt>>({});

const agentKey = (project: string | null | undefined, agent: string) => `${project ?? ""}\u0000${agent}`;

/** The prompt delivered to `agent` that it has not picked up yet, or null. Reactive. */
export function deliveredTo(project: string | null | undefined, agent: string): DeliveredPrompt | null {
  return delivered()[agentKey(project, agent)] ?? null;
}

export function markDelivered(project: string | null | undefined, agent: string, text: string, at = Date.now()): void {
  delivered.set({ ...delivered(), [agentKey(project, agent)]: { agent, text, at } });
}

export function clearDelivered(project: string | null | undefined, agent: string): void {
  const k = agentKey(project, agent);
  if (!(k in delivered())) return;
  const next = { ...delivered() };
  delete next[k];
  delivered.set(next);
}

/** Whitespace-insensitive: the transcript wraps and trims what it shows. */
const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * True once the agent picked the prompt up: a user turn in its transcript (after the delivery)
 * starts with the prompt's first words. Pure.
 */
export function pickedUp(text: string, userTurns: readonly string[]): boolean {
  const want = squash(text).slice(0, 40);
  if (!want) return true;
  return userTurns.some((u) => {
    const got = squash(u);
    return got.startsWith(want) || (got.length >= 12 && want.startsWith(got.slice(0, 40)));
  });
}

// ------------------------------------------------------------------ the goal sent to the lead

/** The goal the user sent to the lead, per project: the board shows the lead planning (F12). */
export interface GoalSent {
  text: string;
  at: number;
  /** The board's task count when it was sent ("N tasks so far" counts from here). */
  tasksBefore: number;
  /** Held in the app because the lead was not ready (it sends when the lead is). */
  held: boolean;
}

const goals = signal<Record<string, GoalSent>>({});

export function goalSentIn(project: string | null | undefined): GoalSent | null {
  return goals()[project ?? ""] ?? null;
}

export function setGoalSent(project: string | null | undefined, goal: GoalSent | null): void {
  const k = project ?? "";
  const next = { ...goals() };
  if (goal) next[k] = goal;
  else delete next[k];
  goals.set(next);
}

/** Forgets every draft, delivered prompt and goal (tests; a machine switch). */
export function resetDrafts(): void {
  drafts.set({});
  delivered.set({});
  goals.set({});
}

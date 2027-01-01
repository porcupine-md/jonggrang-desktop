// Which task the drawer shows, and the pending review comments per task. Module
// state, so any screen (kanban card, inbox item, agent header chip, a tool card's
// "Diff ↗") opens the drawer without a ShellApi change; the shell mounts one
// <TaskDrawerHost> that draws it while `taskDrawerState()` is set.
import { signal } from "nsh";
import type { DrawerTab, PendingComment } from "./model";

export interface TaskDrawerState {
  id: string;
  tab: DrawerTab;
  /** Changes tab: the file to expand and scroll to. */
  file: string | null;
}

export interface OpenTaskDrawerOptions {
  tab?: DrawerTab;
  file?: string | null;
}

const state = signal<TaskDrawerState | null>(null);
/** Pending comments by task id. They stay while the drawer closes and opens again. */
const comments = signal<Record<string, PendingComment[]>>({});
let seq = 0;

/** The open drawer (reactive), or null. */
export const taskDrawerState = () => state();

/** Opens the drawer on `id` (Overview unless `tab` says otherwise). */
export function openTaskDrawer(id: string, opts: OpenTaskDrawerOptions = {}): void {
  state.set({ id, tab: opts.tab ?? (opts.file ? "changes" : "overview"), file: opts.file ?? null });
}

export function closeTaskDrawer(): void {
  state.set(null);
}

/** Switches the open drawer's tab. */
export function setDrawerTab(tab: DrawerTab): void {
  const s = state();
  if (s) state.set({ ...s, tab });
}

export const pendingComments = (task: string): PendingComment[] => comments()[task] ?? [];

export function addComment(task: string, c: Omit<PendingComment, "id">): PendingComment {
  const full = { ...c, id: `c${++seq}` };
  comments.set({ ...comments(), [task]: [...pendingComments(task), full] });
  return full;
}

export function removeComment(task: string, id: string): void {
  comments.set({ ...comments(), [task]: pendingComments(task).filter((c) => c.id !== id) });
}

export function clearComments(task: string): void {
  const next = { ...comments() };
  delete next[task];
  comments.set(next);
}

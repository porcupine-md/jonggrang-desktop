// v6 F7: "Always allow jonggrang tools for this team". Under `--ask` every jonggrang MCP tool
// (task_next, link_send, lease_list …) prompts once per agent. With this on for a project, the
// app answers each such prompt with Claude's "Yes, and don't ask again for <tool>" as it comes,
// so each agent asks at most once per tool and only while nobody is looking. The host offers no
// allow rule for a running team (bridge/API_GAPS.txt 49), so the app does it prompt by prompt.
// Shell commands and edits still ask.
import { signal } from "nsh";
import type { Store } from "../../store";
import { alwaysAllowKey, answerButtons, isJonggrangToolPrompt } from "../agent/model";
import { promptId } from "./attention";
import { projectName } from "./model";

/** Projects whose jonggrang tool prompts the app answers by itself (for the app's lifetime). */
export const autoAllowProjects = signal<string[]>([]);
/** How many prompts it answered, per project (the Inbox shows it). */
export const autoAllowCount = signal<Record<string, number>>({});

/** How often a project with auto-allow on is checked for a new prompt (ms). */
export const AUTO_ALLOW_POLL_MS = 400;
/** A prompt still on screen this long after its answer is answered again (ms). */
const RESEND_MS = 4000;

let active: Store | null = null;
const sent = new WeakMap<Store, Map<string, { id: string; at: number }>>();
const timers = new WeakMap<Store, ReturnType<typeof setInterval>>();

/** The project auto-allow is keyed by: the store's open project. */
const projectOf = (store: Store): string | null => projectName(store);

export const autoAllowOn = (store: Store | null = active): boolean => {
  const p = store ? projectOf(store) : null;
  return !!p && autoAllowProjects().includes(p);
};

/** Answers every jonggrang tool prompt of the open project once (Always allow, else Allow once);
 * returns how many it sent. Pure over the store, so tests call it. */
export function sweepAutoAllow(store: Store, now = Date.now()): number {
  if (!autoAllowOn(store) || !store.canAct()) return 0;
  const project = projectOf(store)!;
  let log = sent.get(store);
  if (!log) sent.set(store, (log = new Map()));
  let n = 0;
  for (const v of store.liveAgentViews()) {
    const box = v.needsInput;
    if (!isJonggrangToolPrompt(box)) continue;
    const id = promptId(box)!;
    const last = log.get(v.name);
    if (last && last.id === id && now - last.at < RESEND_MS) continue;
    const key = alwaysAllowKey(box!) ?? answerButtons(box!).find((b) => b.role === "once")?.key;
    if (!key) continue;
    log.set(v.name, { id, at: now });
    n++;
    void store.approve(v.name, key).catch(() => {});
  }
  if (n) autoAllowCount.set({ ...autoAllowCount(), [project]: (autoAllowCount()[project] ?? 0) + n });
  return n;
}

function ensureTimer(store: Store): void {
  if (timers.has(store)) return;
  timers.set(store, setInterval(() => sweepAutoAllow(store), AUTO_ALLOW_POLL_MS));
}

/** Registers the app's store (inboxState does, at the shell's first render). */
export function watchAutoAllow(store: Store): void {
  active = store;
  if (autoAllowProjects().length) ensureTimer(store);
}

/** Turns auto-allow on or off for the open project of `store` (the registered one by default).
 * Returns false when there is no store or project to key it by. */
export function setAutoAllow(on: boolean, store: Store | null = active): boolean {
  const p = store ? projectOf(store) : null;
  if (!store || !p) return false;
  const cur = autoAllowProjects();
  autoAllowProjects.set(on ? (cur.includes(p) ? cur : [...cur, p]) : cur.filter((x) => x !== p));
  if (on) {
    ensureTimer(store);
    sweepAutoAllow(store);
  }
  return true;
}

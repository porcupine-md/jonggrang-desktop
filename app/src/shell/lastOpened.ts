// The machine and project the app last had open, kept in Storage so the next launch can
// skip First run and go straight back in when its silent checks pass (firstrun relaunchCheck).
import { Storage } from "nsh";
import type { LastOpened } from "../screens/firstrun";
import type { ViewId } from "../screens";

/** Storage key of the last opened `{machine, project}`. */
export const LAST_OPENED_KEY = "jonggrang.lastOpened";

/** Parses a stored value; null when missing or malformed. */
export function parseLastOpened(v: string | null | undefined): LastOpened | null {
  if (!v) return null;
  try {
    const o = JSON.parse(v) as Partial<LastOpened>;
    if (!o || typeof o.machine !== "string" || !o.machine) return null;
    return { machine: o.machine, project: typeof o.project === "string" && o.project ? o.project : null };
  } catch {
    return null;
  }
}

/** The stored last opened project, or null (first launch). */
export function loadLastOpened(): Promise<LastOpened | null> {
  return Storage.getItem(LAST_OPENED_KEY).then(parseLastOpened, () => null);
}

let saved: string | null = null;

/** Stores `last` (skipped when it is what was stored last). */
export function saveLastOpened(last: LastOpened): void {
  const v = JSON.stringify(last);
  if (v === saved) return;
  saved = v;
  Storage.setItem(LAST_OPENED_KEY, v).catch(() => undefined);
}

/** Storage key of the last desktop view (Board, Inbox…): a dev reload or a restart with the
 * connection still up comes back to it instead of the Inbox (BB-29). */
export const LAST_VIEW_KEY = "jonggrang.lastView";
const VIEW_IDS: readonly ViewId[] = ["inbox", "activity", "board", "files", "memory", "machines"];

/** A stored view id, or null when missing or not a view. */
export const parseLastView = (v: string | null | undefined): ViewId | null => (VIEW_IDS as readonly string[]).includes(v ?? "") ? (v as ViewId) : null;

export function loadLastView(): Promise<ViewId | null> {
  return Storage.getItem(LAST_VIEW_KEY).then(parseLastView, () => null);
}

let savedView: string | null = null;

/** Stores the view shown (skipped when unchanged). */
export function saveLastView(view: ViewId): void {
  if (view === savedView) return;
  savedView = view;
  Storage.setItem(LAST_VIEW_KEY, view).catch(() => undefined);
}

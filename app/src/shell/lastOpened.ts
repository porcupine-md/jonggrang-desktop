// The machine and project the app last had open, kept in Storage so the next launch can
// skip First run and go straight back in when its silent checks pass (firstrun relaunchCheck).
import { Storage } from "nsh";
import type { LastOpened } from "../screens/firstrun";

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

// The desktop Board's view (Kanban | List) and its status filter (Ongoing | Done | All),
// each remembered per project in NSH Storage as one JSON map { project: value }.
import { signal, Storage } from "nsh";

export type BoardView = "kanban" | "list";
/** Which tasks the board shows: in flight (queued … failed), done, or every task. */
export type BoardStatus = "ongoing" | "done" | "all";

/** Storage key of the per-project view map. */
export const BOARD_VIEW_STORAGE_KEY = "jonggrang.boardView";
/** Storage key of the per-project status filter map. */
export const BOARD_STATUS_STORAGE_KEY = "jonggrang.boardStatus";
export const DEFAULT_BOARD_VIEW: BoardView = "kanban";

export function isBoardView(v: unknown): v is BoardView {
  return v === "kanban" || v === "list";
}

export function isBoardStatus(v: unknown): v is BoardStatus {
  return v === "ongoing" || v === "done" || v === "all";
}

/** Parses a stored map; entries `ok` refuses are dropped. */
function parseMap<T>(raw: string | null, ok: (v: unknown) => v is T): Record<string, T> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, T> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (ok(x)) out[k] = x;
    return out;
  } catch {
    return {};
  }
}

/** Parses the stored view map; junk entries are dropped. */
export function parseBoardViews(raw: string | null): Record<string, BoardView> {
  return parseMap(raw, isBoardView);
}

/** Parses the stored status filter map; junk entries are dropped. */
export function parseBoardStatuses(raw: string | null): Record<string, BoardStatus> {
  return parseMap(raw, isBoardStatus);
}

/** One per-project map in Storage: read once, picks made before the read finishes win. */
function projectMap<T>(key: string, ok: (v: unknown) => v is T) {
  const values = signal<Record<string, T>>({});
  let started: Promise<void> | undefined;
  const picked = new Set<string>();
  return {
    load(): Promise<void> {
      started ??= Storage.getItem(key).then(
        (raw) => {
          const stored = parseMap(raw, ok);
          const now = values();
          for (const p of picked) if (now[p] !== undefined) stored[p] = now[p];
          values.set(stored);
        },
        () => undefined,
      );
      return started;
    },
    get: (project: string): T | undefined => values()[project],
    set(project: string, value: T): Promise<void> {
      picked.add(project);
      const next = { ...values(), [project]: value };
      values.set(next);
      return Storage.setItem(key, JSON.stringify(next)).catch(() => undefined);
    },
  };
}

const views = projectMap(BOARD_VIEW_STORAGE_KEY, isBoardView);
const statuses = projectMap(BOARD_STATUS_STORAGE_KEY, isBoardStatus);

/** Reads the stored view and status maps once. Idempotent: later calls return the same promise. */
export function loadBoardViews(): Promise<void> {
  return Promise.all([views.load(), statuses.load()]).then(() => undefined);
}

/** The project's view (reactive); Kanban until the user picks List. */
export function boardViewFor(project: string): BoardView {
  return views.get(project) ?? DEFAULT_BOARD_VIEW;
}

/** Sets and persists the project's view. Resolves once it is stored. */
export function setBoardView(project: string, view: BoardView): Promise<void> {
  return views.set(project, view);
}

/** The project's picked status filter (reactive), or null before the user picks one (the board
 * then defaults to Ongoing while anything is in flight, else All). */
export function boardStatusFor(project: string): BoardStatus | null {
  return statuses.get(project) ?? null;
}

/** Sets and persists the project's status filter. Resolves once it is stored. */
export function setBoardStatus(project: string, status: BoardStatus): Promise<void> {
  return statuses.set(project, status);
}

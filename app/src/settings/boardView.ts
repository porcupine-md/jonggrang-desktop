// The desktop Board's view (Kanban | List), remembered per project in NSH Storage
// as one JSON map { project: "kanban" | "list" }.
import { signal, Storage } from "nsh";

export type BoardView = "kanban" | "list";

/** Storage key of the per-project view map. */
export const BOARD_VIEW_STORAGE_KEY = "jonggrang.boardView";
export const DEFAULT_BOARD_VIEW: BoardView = "kanban";

export function isBoardView(v: unknown): v is BoardView {
  return v === "kanban" || v === "list";
}

/** Parses the stored map; junk entries are dropped. */
export function parseBoardViews(raw: string | null): Record<string, BoardView> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, BoardView> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (isBoardView(x)) out[k] = x;
    return out;
  } catch {
    return {};
  }
}

const views = signal<Record<string, BoardView>>({});
let started: Promise<void> | undefined;
/** Projects picked while the first read was pending: those picks win over the stored value. */
const picked = new Set<string>();

/** Reads the stored map once. Idempotent: later calls return the same promise. */
export function loadBoardViews(): Promise<void> {
  started ??= Storage.getItem(BOARD_VIEW_STORAGE_KEY).then(
    (raw) => {
      const stored = parseBoardViews(raw);
      const now = views();
      for (const p of picked) if (now[p]) stored[p] = now[p];
      views.set(stored);
    },
    () => undefined,
  );
  return started;
}

/** The project's view (reactive); Kanban until the user picks List. */
export function boardViewFor(project: string): BoardView {
  return views()[project] ?? DEFAULT_BOARD_VIEW;
}

/** Sets and persists the project's view. Resolves once it is stored. */
export function setBoardView(project: string, view: BoardView): Promise<void> {
  picked.add(project);
  const next = { ...views(), [project]: view };
  views.set(next);
  return Storage.setItem(BOARD_VIEW_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
}

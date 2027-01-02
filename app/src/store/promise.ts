// Promise helpers shared by the native backend, the mock and the store
// (no native import here, so the mock can use them).

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Marks `p` handled so that a rejection nobody awaits (e.g. after `cancel()`)
 * is not reported as unhandled; awaiting `p` still sees the rejection. */
export function handled<T>(p: Promise<T>): Promise<T> {
  p.catch(() => undefined);
  return p;
}

/** True for the rejection of a cancelled pairing's `done` (see `PairHandle`). */
export const isPairCancelled = (e: unknown) => message(e) === "cancelled";

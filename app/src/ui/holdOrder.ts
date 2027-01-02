// Lists that don't move under the pointer (design/v6-FRICTION.md F5): while the pointer is over a
// list, its rows keep their places. A row whose item left stays where it was, marked `gone`
// (drawn faded, taking no presses), and new rows join at the end. When the pointer leaves, the
// list takes its real order with a layout animation, so gone rows collapse and the rest slide.
import { computed, LayoutAnimation, signal, type Accessor } from "nsh";

export interface Held<T> {
  key: string;
  item: T;
  /** The item left the list while it was held: keep its place, take no presses. */
  gone: boolean;
}

/** The rows to show: `next` in its own order, or, while `frozen`, in `prev`'s order (pure). */
export function holdOrder<T>(prev: readonly Held<T>[], next: readonly T[], key: (t: T) => string, frozen: boolean): Held<T>[] {
  if (!frozen) return next.map((item) => ({ key: key(item), item, gone: false }));
  const fresh = new Map(next.map((item) => [key(item), item] as const));
  const held = prev.map((p) => {
    const item = fresh.get(p.key);
    return item === undefined ? { key: p.key, item: p.item, gone: true } : { key: p.key, item, gone: false };
  });
  const seen = new Set(prev.map((p) => p.key));
  for (const item of next) if (!seen.has(key(item))) held.push({ key: key(item), item, gone: false });
  return held;
}

const sameKeys = <T>(a: readonly Held<T>[], b: readonly Held<T>[]) => a.length === b.length && a.every((x, i) => x.key === b[i].key && x.gone === b[i].gone);

/** The pointer is over a list: spread `hoverProps` on its container. */
export function listHover() {
  const over = signal(false);
  return {
    over,
    hoverProps: {
      onMouseEnter: () => over.set(true),
      onMouseLeave: () => over.set(false),
    },
  };
}

/**
 * `items` held in place while `frozen()` (the pointer over the list). A change of the shown
 * order or of the rows (a removal, a re-sort once the pointer left) animates (`animate`).
 */
export function heldList<T>(items: () => readonly T[], key: (t: T) => string, frozen: () => boolean, animate = true): Accessor<Held<T>[]> {
  return computed<Held<T>[]>((prev) => {
    const next = holdOrder(prev ?? [], items(), key, frozen());
    if (animate && prev && prev.length > 0 && !sameKeys(prev, next)) LayoutAnimation.easeInEaseOut();
    return prev && sameKeys(prev, next) && prev.every((p, i) => p.item === next[i].item) ? prev : next;
  });
}

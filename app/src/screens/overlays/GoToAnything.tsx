// The v4 ⌘K palette (design/v4-SPEC.md §3.7, 09-palette.png): 640pt wide over a
// dark scrim on desktop, full screen on phones (§6.7). One query; results grouped
// Commands, Agents, Tasks, Files with status pills and each command's shortcut;
// the first result is selected. Prefixes `>` `@` `#` (and `/`) scope the groups.
// ⏎ runs the selection, ⌘⏎ opens it in a split. Contextual commands (Approve
// <task> while its review waits for the user) come first (entries.ts).
// Performance (design/v6-PERF.md C1): the entries are a snapshot taken on open
// and refreshed at most once a second, not rebuilt on every store change; the
// list renders at most MAX_ROWS rows, and keeps its rows when nothing changed.
// v6 F13: typing filters in JS over an index built once per snapshot (entries.ts
// matches), the field keeps its own text (no query echoed back to the host), and
// the snapshot does not refresh while the user is typing.
import { cleanup, computed, keymap as keys, signal, untracked, View } from "nsh";
import { Label } from "../../ui";
import type { OpenMode } from "../types";
import { capRows, entryId, matches, paletteEntries, sameRows, visibleEntries, type EntryContext, type PaletteEntry } from "./entries";
import { keyOf } from "./keymap";
import { KeyHint, V3Palette } from "./Palette";

export interface GoToAnythingProps extends EntryContext {
  /** The query it opens with (`"@"` for Go to Agent…). */
  initialQuery?: string;
  /** "split" (⌘\\, BB-05): agents only, titled "Split with…"; Enter splits with the row. */
  scope?: "split";
  /** The agent already shown (the split picker leaves it out). */
  exclude?: string | null;
  onClose: () => void;
}

/**
 * The split picker's rows: the agents of `all` (no commands, tasks, files or plain shells), minus
 * `exclude`, filtered by every word of `query`. No digit keycaps: ⌘1… open an agent, not a split.
 */
export function splitRows(all: PaletteEntry[], query: string, exclude?: string | null): PaletteEntry[] {
  const q = query.replace(/^@/, "").trim().toLowerCase();
  return all
    .filter((e) => e.id.startsWith("agent:") && e.label !== exclude && matches(e, q))
    .map((e) => ({ ...e, shortcut: undefined }));
}

/** How often the open palette takes a new snapshot of the board. */
export const REFRESH_MS = 1000;

export function GoToAnything(props: GoToAnythingProps) {
  const query = signal(props.initialQuery ?? "");
  /** The row ⌘⏎ opens in a split. */
  const highlighted = signal<string | null>(null);
  /** Ticks once a second while open: the only thing that rebuilds the entries. */
  const tick = signal(0);
  /** When the user last typed: the snapshot holds still while they type (v6 F13). */
  let typedAt = 0;
  const timer = setInterval(() => {
    if (Date.now() - typedAt >= REFRESH_MS) tick.update((n) => n + 1);
  }, REFRESH_MS);
  cleanup(() => clearInterval(timer));
  // Untracked: the store's changes (views ~9/s, task.added, team_status) must not rebuild every entry.
  const all = computed<PaletteEntry[]>(
    () => {
      tick();
      return untracked(() => paletteEntries(props));
    },
    { equals: sameRows },
  );
  const picker = () => props.scope === "split";
  const shown = computed<PaletteEntry[]>(
    () => capRows(picker() ? splitRows(all(), query(), props.exclude) : visibleEntries(all(), query(), props.controller.recent())),
    { equals: sameRows },
  );
  const phone = () => props.shell.layout() === "mobile";
  const desktop = () => props.shell.layout() === "desktop";

  const select = (raw: string, split = false) => {
    const id = entryId(raw);
    const entry = all().find((e) => e.id === id);
    // Read before closing: the scope is the overlay state's, which closing clears.
    const pick = picker();
    props.onClose();
    if (!entry || entry.disabled) return;
    if (!id.startsWith("cmd:") && !pick) props.controller.remember(id);
    const mode: OpenMode = pick || (split && desktop()) ? "split" : "pin";
    entry.run(mode);
  };

  // ⌘⏎: open the selection in a split. "always": the query field has the focus.
  keys.bind(
    "mod+enter",
    () => {
      const id = highlighted() ?? shown().find((e) => !e.disabled)?.id;
      if (id) select(id, true);
    },
    { when: "always" },
  );

  const sheetKey = () => keyOf(props.keymap ?? [], "shortcuts") ?? "?";

  return (
    <View testID="overlay-palette" class={phone() ? "absolute inset-0 flex-col bg-background p-2" : "absolute inset-0 items-center pt-[120px]"}>
      <If when={!phone()}>
        <View testID="palette-scrim" class="absolute inset-0 bg-background/70" onPress={props.onClose} />
      </If>
      <View testID="palette-panel" class={phone() ? "flex-1 flex-col" : "w-[640px] max-w-full flex-col border border-hairline rounded-[12px]"}>
        <V3Palette
          testID="goto"
          v4={!phone()}
          fill={phone()}
          filterable={false}
          items={shown()}
          defaultQuery={untracked(query)}
          onQueryChange={(q) => {
            typedAt = Date.now();
            query.set(q);
          }}
          onHighlight={(id) => highlighted.set(id)}
          onSelect={(id) => select(id)}
          onCancel={props.onClose}
          title={picker() ? "Split with…" : undefined}
          emptyText={picker() ? "No other agent to split with" : undefined}
          placeholder={picker() ? "Search agents" : "Search commands, agents, tasks, files"}
          hints={
            picker()
              ? [
                  { key: "↑↓", label: "move" },
                  { key: "⏎", label: "split" },
                ]
              : phone()
              ? [{ key: "⏎", label: "open" }]
              : [
                  { key: "↑↓", label: "move" },
                  { key: "⏎", label: "run" },
                  // ⌘⏎ is the same key as the keymap's "type into the terminal" row.
                  ...(desktop() ? [{ key: keyOf(props.keymap ?? [], "type-terminal") ?? "⌘⏎", label: "open in split" }] : []),
                  { key: ">", label: "commands" },
                  { key: "@", label: "agents" },
                  { key: "#", label: "tasks" },
                ]
          }
          footerEnd={
            phone() || picker() ? undefined : (
              <View testID="goto-shortcuts" role="button" accessibilityLabel="All shortcuts" onPress={() => props.controller.openShortcuts()}>
                <View class="flex-row items-center gap-1">
                  <Label size="sm" tone="muted">All shortcuts</Label>
                  <KeyHint label={sheetKey()} />
                </View>
              </View>
            )
          }
        />
      </View>
    </View>
  );
}

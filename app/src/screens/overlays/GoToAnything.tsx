// Cmd/Ctrl+K Go to Anything (§5.7): the v3 'Jump to…' panel (Palette.tsx), 600pt,
// 80pt under the top on desktop (Open as split in its footer), full screen on phones (§6.7). Prefixes scope it (`>` `@` `#` `/` `?`).
import { signal, View } from "nsh";
import { Label, V3_RADIUS } from "../../ui";
import type { OpenMode } from "../types";
import { entryId, paletteEntries, visibleEntries, type EntryContext } from "./entries";
import { V3Palette } from "./Palette";

export interface GoToAnythingProps extends EntryContext {
  /** The query it opens with (`"@"` for Go to Agent…). */
  initialQuery?: string;
  onClose: () => void;
}

export function GoToAnything(props: GoToAnythingProps) {
  const query = signal(props.initialQuery ?? "");
  /** The next choice opens as a split (the ⊟ toggle; Cmd+Return in §5.7). */
  const asSplit = signal(false);
  const all = () => paletteEntries(props);
  const shown = () => visibleEntries(all(), query(), props.controller.recent());
  const phone = () => props.shell.layout() === "mobile";

  const select = (raw: string) => {
    const id = entryId(raw);
    const entry = all().find((e) => e.id === id);
    props.onClose();
    if (!entry || entry.disabled) return;
    if (!id.startsWith("cmd:")) props.controller.remember(id);
    const mode: OpenMode = asSplit() && props.shell.layout() === "desktop" ? "split" : "pin";
    entry.run(mode);
  };

  return (
    <View
      testID="overlay-palette"
      class={phone() ? "absolute inset-0 flex-col bg-background p-2" : "absolute inset-0 items-center bg-background/60 pt-20"}
    >
      <View class={phone() ? "flex-1 flex-col" : "w-[600px] max-w-full flex-col px-4"}>
        <V3Palette
          testID="goto"
          fill={phone()}
          items={shown()}
          query={query()}
          onQueryChange={(q) => query.set(q)}
          onSelect={select}
          onCancel={props.onClose}
          placeholder="Jump to…"
          hints={
            phone()
              ? [{ key: "↵", label: "open" }]
              : [
                  { key: "↵", label: asSplit() ? "open as split" : "open" },
                  { key: ">", label: "commands" },
                  { key: "@", label: "agents" },
                  { key: "#", label: "tasks" },
                  { key: "esc", label: "close" },
                ]
          }
          footerEnd={
            props.shell.layout() === "desktop" ? (
              <View
                testID="goto-split"
                role="button"
                accessibilityLabel="Open as split"
                accessibilityState={{ pressed: asSplit() }}
                onPress={() => asSplit.set(!asSplit())}
                class={`h-6 flex-row items-center gap-1.5 px-2 ${V3_RADIUS.row} ${asSplit() ? "bg-tone-blue" : "hover:bg-raised"}`}
              >
                <SplitIcon on={asSplit()} />
                <Label size="sm" tone={asSplit() ? "on" : "muted"} medium={asSplit()}>{asSplit() ? "Split: on" : "Open as split"}</Label>
              </View>
            ) : undefined
          }
        />
      </View>
    </View>
  );
}

/** Two side-by-side panes, drawn (no ⊟ glyph). */
function SplitIcon(props: { on: boolean }) {
  const line = () => (props.on ? "border-on-tone" : "border-muted-foreground");
  return (
    <View class={`h-[10px] w-[12px] flex-row rounded-[2px] border ${line()}`}>
      <View class={`flex-1 border-r ${line()}`} />
      <View class="flex-1" />
    </View>
  );
}

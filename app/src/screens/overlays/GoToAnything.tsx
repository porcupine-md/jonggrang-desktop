// Cmd/Ctrl+K Go to Anything (§5.7): a 640pt Command centred 20% from the top
// on desktop, full screen on phones (§6.7). Prefixes scope it (`>` `@` `#` `/` `?`).
import { signal, Text, View } from "nsh";
import { CommandPalette, TEXT_SIZE } from "../../ui";
import type { OpenMode } from "../types";
import { entryId, paletteEntries, visibleEntries, type EntryContext } from "./entries";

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
      class={phone() ? "absolute inset-0 bg-background pt-2" : "absolute inset-0 items-center bg-crust/40 pt-[20%]"}
    >
      <View class={phone() ? "flex-1 px-2" : "w-[640px] max-w-full px-4"}>
        <CommandPalette
          testID="goto"
          items={shown()}
          query={query()}
          onQueryChange={(q) => query.set(q)}
          onSelect={select}
          onCancel={props.onClose}
          placeholder="Search agents, tasks, files…  > commands  @ agents  # tasks  / files  ? memory"
          footer={asSplit() ? "↵ open as split   esc close" : "↵ open   esc close"}
        />
        <If when={props.shell.layout() === "desktop"}>
          <View class="flex-row justify-end pt-1">
            <View
              testID="goto-split"
              role="button"
              accessibilityLabel="Open as split"
              accessibilityState={{ pressed: asSplit() }}
              onPress={() => asSplit.set(!asSplit())}
              class={`rounded-sm px-2 py-0.5 ${asSplit() ? "bg-primary" : "bg-popover"}`}
            >
              <View class="flex-row">
                <SplitLabel on={asSplit()} />
              </View>
            </View>
          </View>
        </If>
      </View>
    </View>
  );
}

function SplitLabel(props: { on: boolean }) {
  return (
    <Text class={`font-mono ${TEXT_SIZE.xs} ${props.on ? "text-primary-foreground" : "text-muted-foreground"}`}>
      {props.on ? "⊟ split: on" : "⊟ split"}
    </Text>
  );
}

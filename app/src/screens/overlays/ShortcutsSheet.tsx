// Keyboard Shortcuts (§5.8, Cmd+/ and Help menu): a searchable sheet grouped
// like the menus, generated from the shell's key map (its application menu).
import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { MenuItem } from "nsh/desktop";
import { Mono, Sheet, TEXT_SIZE } from "../../ui";
import { filterGroups, shortcutGroups } from "./keymap";

export interface ShortcutsSheetProps {
  open: boolean;
  /** The shell's application menu (`buildMenu(...)`). */
  menu: readonly (MenuItem | null | undefined | false)[];
  onClose: () => void;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function ShortcutsSheet(props: ShortcutsSheetProps) {
  const query = signal("");
  const groups = () => filterGroups(shortcutGroups(props.menu), query());
  return (
    <Sheet testID="shortcuts" open={props.open} onClose={props.onClose} title="Keyboard Shortcuts" side="right">
      <View class="flex-1 flex-col gap-2">
        <Input
          testID="shortcuts-search"
          value={query()}
          placeholder="Search shortcuts"
          accessibilityLabel="Search shortcuts"
          onChange={(e) => query.set(e.value)}
          class={`h-8 rounded-sm border border-input bg-background px-2 font-mono ${TEXT_SIZE.sm} text-foreground`}
        />
        <Scroll class="flex-1">
          <View testID="shortcuts-list" class="flex-col gap-3">
            <Each of={groups()}>
              {(g) => (
                <View testID={`shortcuts-group-${slug(g().title)}`} class="flex-col">
                  <Text class={`${TEXT_SIZE.xs} font-semibold text-muted-foreground`}>{g().title.toUpperCase()}</Text>
                  <Each of={g().rows}>
                    {(r) => (
                      <View testID={`shortcut-${slug(r().label)}`} class="h-6 flex-row items-center gap-2">
                        <Text class={`flex-1 ${TEXT_SIZE.sm} ${r().disabled ? "text-muted-foreground" : "text-popover-foreground"}`}>{r().label}</Text>
                        <View class="rounded-sm border border-border bg-mantle px-1">
                          <Text class={`font-mono ${TEXT_SIZE.xs} text-foreground`}>{r().display}</Text>
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              )}
            </Each>
            <If when={groups().length === 0}>
              <Mono testID="shortcuts-empty" tone="muted">no shortcuts match</Mono>
            </If>
          </View>
        </Scroll>
      </View>
    </Sheet>
  );
}

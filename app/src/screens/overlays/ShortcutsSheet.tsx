// Keyboard Shortcuts (§5.8, Cmd+/ and Help menu): a searchable sheet grouped
// like the menus, generated from the shell's key map (its application menu).
// v3: a surface sheet with Inter rows; the search field and each group sit one
// tone step up (raised) instead of nested borders; keys are borderless mono caps.
import { Scroll, signal, Text, View } from "nsh";
import { Input, Sheet as BaseSheet } from "nsh/base";
import type { MenuItem } from "nsh/desktop";
import { Label, V3_RADIUS } from "../../ui";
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
    <BaseSheet
      testID="shortcuts"
      open={props.open}
      side="right"
      accessibilityLabel="Keyboard Shortcuts"
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropClass="bg-background/60"
      popupClass="w-96 flex-col bg-surface"
    >
      <View class="flex-1 flex-col gap-3 p-4">
        <Label size="lg" tone="strong">Keyboard Shortcuts</Label>
        <Input
          testID="shortcuts-search"
          value={query()}
          placeholder="Search shortcuts"
          accessibilityLabel="Search shortcuts"
          onChange={(e) => query.set(e.value)}
          class={`h-8 bg-raised px-2.5 font-sans text-[13px] leading-[18px] text-strong ${V3_RADIUS.row}`}
        />
        <Scroll class="flex-1">
          <View testID="shortcuts-list" class="flex-col gap-4">
            <Each of={groups()}>
              {(g) => (
                <View testID={`shortcuts-group-${slug(g().title)}`} class="flex-col gap-1">
                  <View class="h-5 justify-center px-2">
                    <Label size="xs" tone="faint">{g().title.toUpperCase()}</Label>
                  </View>
                  <Each of={g().rows}>
                    {(r) => (
                      <View testID={`shortcut-${slug(r().label)}`} class={`h-7 flex-row items-center gap-2 px-2 hover:bg-raised ${V3_RADIUS.row}`}>
                        <Label class="flex-1" tone={r().disabled ? "faint" : "text"} truncate>{r().label}</Label>
                        <View class={`h-5 items-center justify-center bg-raised px-1.5 ${V3_RADIUS.sm}`}>
                          <Text class="font-mono text-[11px] leading-[14px] text-foreground">{r().display}</Text>
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              )}
            </Each>
            <If when={groups().length === 0}>
              <View class="px-2 py-3">
                <Label testID="shortcuts-empty" tone="muted">No shortcuts match</Label>
              </View>
            </If>
          </View>
        </Scroll>
      </View>
    </BaseSheet>
  );
}

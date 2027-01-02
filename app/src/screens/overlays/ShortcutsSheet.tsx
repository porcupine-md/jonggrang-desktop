// ⌘/ Keyboard shortcuts (design/v4-SPEC.md §3.7, 10-shortcuts.png): a 900pt
// panel over a dark scrim, three columns (Navigate, Board / Agent, Split /
// Approvals, Inbox, Review). It lists exactly the §4 table: the rows come from
// the shell's keymap(), the same source the palette's shortcuts use.
import { keymap as keys, Text, View } from "nsh";
import { Label, V3_RADIUS } from "../../ui";
import { keyOf, sheetColumns, type KeymapRow } from "./keymap";
import { KeyHint } from "./Palette";

export interface ShortcutsSheetProps {
  open: boolean;
  /** The §4 keymap (shell/menu.ts keymap()). */
  keymap: readonly KeymapRow[];
  onClose: () => void;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function ShortcutsSheet(props: ShortcutsSheetProps) {
  return (
    <If when={props.open}>
      <SheetPanel keymap={props.keymap} onClose={props.onClose} />
    </If>
  );
}

function SheetPanel(props: { keymap: readonly KeymapRow[]; onClose: () => void }) {
  // Removed with the panel.
  keys.bind("escape", () => props.onClose(), { when: "always" });
  const toggle = () => keyOf(props.keymap, "shortcuts");
  return (
    <View testID="shortcuts" class="absolute inset-0 items-center pt-[200px]">
      <View testID="shortcuts-scrim" class="absolute inset-0 bg-background/70" onPress={props.onClose} />
      <View
        testID="shortcuts-list"
        accessibilityLabel="Keyboard shortcuts"
        class={`w-[900px] max-w-full flex-col gap-4 border border-hairline bg-surface px-[22px] pb-6 pt-[18px] ${V3_RADIUS.card}`}
      >
        <View class="h-6 flex-row items-center gap-2">
          <Label size="lg" tone="strong">Keyboard shortcuts</Label>
          <If when={toggle()}>
            <Label testID="shortcuts-toggle" size="sm" tone="faint">{`${toggle()} toggles this sheet`}</Label>
          </If>
          <View class="flex-1" />
          <View testID="shortcuts-close" role="button" accessibilityLabel="Close" onPress={props.onClose}>
            <KeyHint label="esc" />
          </View>
        </View>
        <View class="flex-row gap-7">
          <Each of={sheetColumns(props.keymap)}>
            {(col, i) => (
              <View testID={`shortcuts-col-${i() + 1}`} class="flex-1 flex-col gap-4">
                <Each of={col()}>
                  {(g) => (
                    <View testID={`shortcuts-group-${slug(g().group)}`} class="flex-col">
                      <View class="h-5 justify-center">
                        <Text class="font-sans text-[11px] leading-[14px] font-semibold text-muted-foreground">{g().group.toUpperCase()}</Text>
                      </View>
                      <Each of={g().rows}>
                        {(r) => (
                          <View testID={`shortcut-${r().id}`} class="min-h-7 flex-row flex-wrap items-center gap-x-2 gap-y-1 border-b border-hairline py-1">
                            {/* v5 §10: the label wraps instead of truncating (Linux Ctrl chips are wide); v6 F13:
                                three wide chips (Ctrl+Shift+B/A/I) drop below the label rather than squeeze it. */}
                            <Label testID={`shortcut-${r().id}-label`} class="min-w-[120px] flex-1">{r().action}</Label>
                            <View class="shrink-0 flex-row items-center gap-1">
                              <Each of={[...r().keys]}>
                                {(k) => (
                                  <If when={k() !== "…"} else={<Text class="font-mono text-[11px] leading-[14px] text-faint">…</Text>}>
                                    <KeyHint label={k()} />
                                  </If>
                                )}
                              </Each>
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </View>
    </View>
  );
}

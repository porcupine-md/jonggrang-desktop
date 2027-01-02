// Mobile terminal key bar (README §6.2): 44pt keys, sticky Ctrl, quick row on long press.
import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { TEXT_SIZE } from "./tokens";

export type KeyId = "esc" | "ctrl" | "tab" | "left" | "up" | "down" | "right" | "paste" | "compose";

export const KEY_LABELS: Record<KeyId, string> = {
  esc: "Esc",
  ctrl: "Ctrl",
  tab: "Tab",
  left: "←",
  up: "↑",
  down: "↓",
  right: "→",
  paste: "⎘",
  compose: "✎",
};

/** Default order; Settings can pass another (Rex's Key Bar Layout). */
export const DEFAULT_KEYBAR: KeyId[] = ["esc", "ctrl", "tab", "left", "up", "down", "right", "paste", "compose"];

/** Long-press Ctrl quick row. */
export const CTRL_QUICK = ["c", "d", "z", "l", "r"];

/** Keys that the Ctrl modifier applies to (paste/compose are actions). */
const MODIFIABLE: KeyId[] = ["esc", "tab", "left", "up", "down", "right"];

export interface KeyBarProps {
  keys?: KeyId[];
  /**
   * A key: `esc`, `tab`, `left`… or `ctrl+<key>` when Ctrl was armed;
   * `paste`, `compose`; quick row sends `ctrl+c` etc.
   */
  onKey: (key: string) => void;
  /** Controlled sticky Ctrl (so typed text can apply it too). */
  ctrl?: boolean;
  onCtrlChange?: (armed: boolean) => void;
  testID?: string;
}

export function KeyBar(props: KeyBarProps) {
  const own = signal(false);
  const quick = signal(false);
  const armed = () => (props.ctrl !== undefined ? props.ctrl : own());
  const setArmed = (v: boolean) => {
    own.set(v);
    props.onCtrlChange?.(v);
  };
  const id = props.testID ?? "keybar";
  const press = (k: KeyId) => {
    quick.set(false);
    if (k === "ctrl") return setArmed(!armed());
    if (armed() && MODIFIABLE.includes(k)) {
      setArmed(false);
      return props.onKey(`ctrl+${k}`);
    }
    props.onKey(k);
  };
  return (
    <View testID={id} class="flex-col border-t border-border bg-card">
      <If when={quick()}>
        <View testID={`${id}-quick`} class="h-11 flex-row">
          <Each of={CTRL_QUICK}>
            {(c) => (
              <BaseButton
                testID={`${id}-ctrl-${c()}`}
                accessibilityLabel={`ctrl+${c()}`}
                onPress={() => {
                  quick.set(false);
                  setArmed(false);
                  props.onKey(`ctrl+${c()}`);
                }}
                class="m-0.5 flex-1 items-center justify-center rounded-sm bg-secondary"
              >
                <Text class={`font-mono ${TEXT_SIZE.sm} text-foreground`}>{`^${c().toUpperCase()}`}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
      <View class="h-11 flex-row">
        <Each of={props.keys ?? DEFAULT_KEYBAR}>
          {(k) => (
            <View
              testID={`${id}-${k()}`}
              role="button"
              accessibilityLabel={k()}
              accessibilityState={{ selected: k() === "ctrl" && armed() }}
              onPress={() => press(k())}
              onLongPress={k() === "ctrl" ? () => quick.set(!quick()) : undefined}
              class={`m-0.5 min-w-11 flex-1 items-center justify-center rounded-sm ${k() === "ctrl" && armed() ? "bg-primary" : "bg-secondary"}`}
            >
              <Text class={`font-mono ${TEXT_SIZE.sm} ${k() === "ctrl" && armed() ? "text-primary-foreground" : "text-foreground"}`}>{KEY_LABELS[k()]}</Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

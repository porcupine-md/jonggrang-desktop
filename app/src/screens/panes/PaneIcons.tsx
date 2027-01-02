// Small drawn icons for the pane header and the phone's agent screen (v3:
// shapes, not font glyphs). Not in the ui kit yet (v3-foundation caveat); they
// move there if another screen needs them.
import { View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { JSX } from "nsh";

export type PaneIconKind = "split" | "zoom" | "more" | "grid" | "keyboard";

/** Stroke colour as border / fill classes. */
const STROKE = { muted: "border-muted-foreground", strong: "border-strong" } as const;
const FILL = { muted: "bg-muted-foreground", strong: "bg-strong" } as const;

export interface PaneIconProps {
  kind: PaneIconKind;
  tone?: "muted" | "strong";
}

/** One drawn icon, 14 pt (grid and keyboard 18 pt). */
export function PaneIcon(props: PaneIconProps) {
  const s = () => STROKE[props.tone ?? "muted"];
  const f = () => FILL[props.tone ?? "muted"];
  return (
    <View class="items-center justify-center">
      <If when={props.kind === "split"}>
        <View class={`h-[12px] w-[14px] flex-row rounded-[2px] border ${s()}`}>
          <View class="flex-1" />
          <View class={`w-px ${f()}`} />
          <View class="flex-1" />
        </View>
      </If>
      <If when={props.kind === "zoom"}>
        <View class="relative h-[12px] w-[12px]">
          <View class={`absolute right-0 top-0 h-[5px] w-[5px] border-r border-t ${s()}`} />
          <View class={`absolute bottom-0 left-0 h-[5px] w-[5px] border-b border-l ${s()}`} />
        </View>
      </If>
      <If when={props.kind === "more"}>
        <View class="flex-row gap-[2px]">
          <View class={`h-[3px] w-[3px] rounded-full ${f()}`} />
          <View class={`h-[3px] w-[3px] rounded-full ${f()}`} />
          <View class={`h-[3px] w-[3px] rounded-full ${f()}`} />
        </View>
      </If>
      <If when={props.kind === "grid"}>
        <View class="flex-col gap-[3px]">
          <View class="flex-row gap-[3px]">
            <View class={`h-[7px] w-[7px] rounded-[2px] border-[1.5px] ${s()}`} />
            <View class={`h-[7px] w-[7px] rounded-[2px] border-[1.5px] ${s()}`} />
          </View>
          <View class="flex-row gap-[3px]">
            <View class={`h-[7px] w-[7px] rounded-[2px] border-[1.5px] ${s()}`} />
            <View class={`h-[7px] w-[7px] rounded-[2px] border-[1.5px] ${s()}`} />
          </View>
        </View>
      </If>
      <If when={props.kind === "keyboard"}>
        <View class={`h-[12px] w-[18px] items-center justify-end rounded-[2px] border-[1.5px] pb-[2px] ${s()}`}>
          <View class={`h-[1.5px] w-[8px] ${f()}`} />
        </View>
      </If>
    </View>
  );
}

export interface HeaderButtonProps {
  label: string;
  icon?: PaneIconKind;
  children?: JSX.Element;
  onPress?: () => void;
  testID?: string;
}

/** A 24 pt ghost icon button for the 28 pt pane header. */
export function HeaderButton(props: HeaderButtonProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="h-6 w-6 items-center justify-center rounded-[4px] hover:bg-raised"
    >
      {props.icon ? <PaneIcon kind={props.icon} /> : props.children}
    </BaseButton>
  );
}

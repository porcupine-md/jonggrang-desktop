// The Appearance row of Settings: Dark / Light / System, as a v3 segmented
// control (surface track, raised selected segment, Inter labels; no borders).
import { View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { Label, V3_RADIUS } from "../ui";
import { THEME_CHOICES, type ThemeChoice, setThemeChoice, themeChoice } from "./theme";

export interface V3SegmentedProps {
  segments: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  testID?: string;
}

/** A v3 segmented control: a bg-surface track, the selected segment on bg-raised. */
export function V3Segmented(props: V3SegmentedProps) {
  return (
    <Tabs testID={props.testID} accessibilityLabel={props.label} orientation="horizontal" class={`flex-row bg-surface p-0.5 ${V3_RADIUS.row}`}>
      <Each of={props.segments}>
        {(seg) => (
          <Tab
            testID={props.testID ? `${props.testID}-${seg().id}` : undefined}
            selected={props.value === seg().id}
            onPress={() => props.onChange(seg().id)}
            class={`h-7 flex-1 flex-row items-center justify-center px-3 ${V3_RADIUS.sm} ${props.value === seg().id ? "bg-raised" : "hover:bg-raised/50"}`}
          >
            <Label tone={props.value === seg().id ? "strong" : "muted"} medium={props.value === seg().id}>{seg().label}</Label>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

export function ThemeSetting(props: { testID?: string }) {
  const id = props.testID ?? "theme-setting";
  return (
    <View testID={id} class="flex-row items-center gap-4">
      <View class="flex-1 flex-col gap-0.5">
        <Label tone="strong" medium>Appearance</Label>
        <Label size="sm" tone="muted">Dark is the default; System follows the OS.</Label>
      </View>
      <View class="w-64">
        <V3Segmented
          testID={`${id}-choice`}
          label="Appearance"
          segments={THEME_CHOICES}
          value={themeChoice()}
          onChange={(v) => void setThemeChoice(v as ThemeChoice)}
        />
      </View>
    </View>
  );
}

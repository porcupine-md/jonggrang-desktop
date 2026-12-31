// The Appearance row of Settings: Dark / Light / System.
import { Text, View } from "nsh";
import { SegmentedControl, TEXT_SIZE } from "../ui";
import { THEME_CHOICES, type ThemeChoice, setThemeChoice, themeChoice } from "./theme";

export function ThemeSetting(props: { testID?: string }) {
  const id = props.testID ?? "theme-setting";
  return (
    <View testID={id} class="flex-row items-center gap-3">
      <View class="flex-1 flex-col">
        <Text class={`${TEXT_SIZE.sm} font-semibold text-foreground`}>Appearance</Text>
        <Text class={`${TEXT_SIZE.xs} text-subtext`}>Dark is the default; System follows the OS.</Text>
      </View>
      <View class="w-64">
        <SegmentedControl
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

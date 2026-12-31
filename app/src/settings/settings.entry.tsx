// Test / preview entry for the settings rows (opened by src/ui/ui.test.tsx).
import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { initTheme, ThemeSetting } from "./index";
import "../../assets/fonts/JetBrainsMono-Regular.ttf";
import "../../assets/fonts/JetBrainsMono-Bold.ttf";

initTheme();
mount(() => (
  <Window id="main">
    {() => (
      <View testID="settings" class="flex-1 flex-col bg-background p-4">
        <ThemeSetting />
      </View>
    )}
  </Window>
));

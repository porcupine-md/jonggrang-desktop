import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { useStore } from "./src/store";
import { Shell } from "./src/shell";
import { initTheme } from "./src/settings";
// Imported for its side effect: registers the "JetBrains Mono" family the
// theme's font-sans / font-mono name (an unused import would be elided).
import "./assets/fonts/JetBrainsMono-Regular.ttf";
import "./assets/fonts/JetBrainsMono-Medium.ttf";
import "./assets/fonts/JetBrainsMono-Bold.ttf";

function App() {
  return <Shell store={useStore()} />;
}

// Dark by default, then the stored Dark/Light/System choice.
void initTheme();

// Desktop: open at a desktop size (phones and tablets ignore the window
// sizes and fill the screen).
mount(() => (
  <Window id="main" title="Jonggrang" defaultSize={{ width: 1280, height: 800 }} minSize={{ width: 360, height: 600 }}>
    {App}
  </Window>
));

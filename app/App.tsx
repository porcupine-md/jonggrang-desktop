import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { useStore } from "./src/store";
import { Shell } from "./src/shell";
// Imported for its side effect: registers the "JetBrains Mono" family the
// theme's font-sans / font-mono name (an unused import would be elided).
import "./assets/fonts/JetBrainsMono-Regular.ttf";
import "./assets/fonts/JetBrainsMono-Medium.ttf";
import "./assets/fonts/JetBrainsMono-Bold.ttf";

function App() {
  return <Shell store={useStore()} />;
}

mount(() => (
  <Window id="main" title="Jonggrang" minSize={{ width: 360, height: 480 }}>
    {App}
  </Window>
));

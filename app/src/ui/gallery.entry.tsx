// Test / preview entry: `open("./gallery.entry.tsx")` in ui.test.tsx.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Gallery } from "./Gallery";
import { initTheme } from "../settings/theme";
import "../../assets/fonts/JetBrainsMono-Regular.ttf";
import "../../assets/fonts/JetBrainsMono-Bold.ttf";

initTheme();
mount(() => <Window id="main">{Gallery}</Window>);

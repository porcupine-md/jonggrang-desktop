// Test / preview entry: `open("./gallery.entry.tsx")` in ui.test.tsx.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Gallery } from "./Gallery";
import "../../assets/fonts/JetBrainsMono-Regular.ttf";
import "../../assets/fonts/JetBrainsMono-Bold.ttf";

mount(() => <Window id="main">{Gallery}</Window>);

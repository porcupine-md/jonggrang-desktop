// v3 kit preview / test entry: `open("./kit.entry.tsx")` in ui.test.tsx,
// or `nsh run src/ui/kit.entry.tsx` for screenshots.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import "./fonts";
import { KitGallery } from "./KitGallery";
import { initTheme } from "../settings/theme";

initTheme();
mount(() => <Window id="main">{KitGallery}</Window>);

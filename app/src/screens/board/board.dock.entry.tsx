// Test entry: the board with ⌘L bound as the shell binds it (requestComposerFocus), for the docked composer to the lead.
import { keymap } from "nsh";
import { requestComposerFocus } from "../../shell/menu";
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

mountBoard(new MockBackend());
keymap.bind("mod+l", () => requestComposerFocus(), { when: "always" });

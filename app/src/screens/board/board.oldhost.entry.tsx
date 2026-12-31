// Test entry: the board over the mock store acting as a 0.47 host, which has no
// review_list (board.test.tsx): the Reviews section falls back to `reviews`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { MOCK_TOOLS, MockBackend, setStore } from "../../store";
import { BoardScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const mock = new MockBackend();
mock.grantValue = null;
mock.tools = MOCK_TOOLS.filter((t) => t !== "review_list");
const store = setStore(mock, FAST);
void store.connect("devbox", "app");
const shell = { open: () => undefined, back: () => undefined, layout: () => "desktop" as const, inspect: () => undefined, openPalette: () => undefined };

mount(() => <Window id="main">{() => <BoardScreen store={store} shell={shell} item={{ kind: "view", view: "board" }} />}</Window>);

// Test entry: the board over the mock store in read-only mode (board.test.tsx).
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { BoardScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const mock = new MockBackend();
const store = setStore(mock, FAST);
void store.connect("devbox", "app").then(() => setTimeout(() => mock.setConn({ mode: "read-only" }), 20));
const shell = { open: () => undefined, back: () => undefined, layout: () => "desktop" as const, inspect: () => undefined, openPalette: () => undefined };

mount(() => <Window id="main">{() => <BoardScreen store={store} shell={shell} item={{ kind: "view", view: "board" }} />}</Window>);

// Test entry: the shell over the offline mock store (shell.test.tsx).
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../store";
import { Shell } from "./Shell";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const store = setStore(new MockBackend(), FAST);

mount(() => <Window id="main">{() => <Shell store={store} />}</Window>);

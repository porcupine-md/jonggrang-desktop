// Test entry: the board screen over the offline mock store (board.test.tsx),
// with a stub shell whose layout follows the window width and which records
// what the screen asks it to open.
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { BoardScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const mock = new MockBackend();
const store = setStore(mock, FAST);
void store.connect("devbox", "app");

const opened = signal<string[]>([]);
const layout = computed<LayoutClass>(() => {
  const w = windowSize().width;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
});
const shell: ShellApi = {
  open: (item: NavItem) => opened.set([...opened(), itemKey(item)]),
  back: () => undefined,
  layout,
  inspect: () => undefined,
  openPalette: () => undefined,
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col">
        <BoardScreen store={store} shell={shell} item={{ kind: "view", view: "board" }} />
        <Text testID="opened" class="text-foreground">{opened().join(",")}</Text>
      </View>
    )}
  </Window>
));

// Shared by the board's test entries: mounts a board screen over a mock store
// with a stub shell whose layout follows the window width and which records
// what the screen asks it to open (the `opened` text).
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { type MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { BoardListScreen, BoardScreen } from "./index";

export const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };

/** Mounts `which` (the responsive BoardScreen, or the list screen at any width) over `mock`. */
export function mountBoard(mock: MockBackend, which: "board" | "list" = "board", after?: () => void) {
  const store = setStore(mock, FAST);
  void store.connect("devbox", "app").then(() => after?.());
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
  const Screen = which === "list" ? BoardListScreen : BoardScreen;
  mount(() => (
    <Window id="main">
      {() => (
        <View class="flex-1 flex-col">
          <Screen store={store} shell={shell} item={{ kind: "view", view: "board" }} />
          <Text testID="opened" class="text-foreground">{opened().join(",")}</Text>
          {/* The Inbox's Needs-you section count, for the board's "Needs you · N" test. */}
          <Text testID="attention-needs" class="text-foreground">{String(store.attentionIn("needs-you").length)}</Text>
          {/* What the shell's error toast would show (store.lastError). */}
          <Text testID="last-error" class="text-foreground">{store.lastError() ?? ""}</Text>
        </View>
      )}
    </Window>
  ));
  return store;
}

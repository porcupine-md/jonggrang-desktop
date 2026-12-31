// Test entry: InboxScreen over the mock store with a recording shell (inbox.test.tsx).
import { mount, signal, View, Text, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { InboxScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
export const backend = new MockBackend();
const store = setStore(backend, FAST);
void store.connect("devbox");

const width = () => windowSize().width;
const opened = signal<string[]>([]);
const shell: ShellApi = {
  open: (item: NavItem, mode?: string) => opened.set([...opened(), `${itemKey(item)}${mode ? `@${mode}` : ""}`]),
  back: () => {},
  layout: (): LayoutClass => (width() < 640 ? "mobile" : width() < 1024 ? "tablet" : "desktop"),
  inspect: () => {},
  openPalette: () => opened.set([...opened(), "palette"]),
};

// Test hooks: the test drives the mock host through these buttons.
const hooks: Record<string, () => void> = {
  "hook-block-w1": () => backend.emit({ type: "agent_status", pane: "w1:p2", status: "blocked" }),
  "hook-done-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "done" }),
  "hook-text-w1": () => backend.setPaneText("w1:p2", "worker-1: allow rm -rf build/? (y/n)\n"),
  "hook-claude-w1": () =>
    backend.setPaneText(
      "w1:p2",
      "● Hi! The calculator tests pass.\n\n╭────────╮\n│ >      │\n╰────────╯\n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n",
    ),
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col">
        <View class="flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => (
              <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-4 w-4">
                <Text class="text-foreground">·</Text>
              </View>
            )}
          </Each>
          <Text testID="opened" class="text-foreground text-[8px]">{opened().join(" ")}</Text>
        </View>
        <InboxScreen store={store} shell={shell} item={{ kind: "view", view: "inbox" }} />
      </View>
    )}
  </Window>
));

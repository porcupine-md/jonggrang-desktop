// Test entry: the shell over the offline mock store (shell.test.tsx).
import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../store";
import { Shell } from "./Shell";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = new MockBackend();
const store = setStore(backend, FAST);

// Test hooks: the test drives the mock host through these (tiny, bottom-left).
const hooks: Record<string, () => void> = {
  "hook-connect": () => void store.connect("devbox").catch(() => {}),
  "hook-block-w1": () => backend.emit({ type: "agent_status", pane: "w1:p2", status: "blocked" }),
  "hook-done-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "done" }),
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1">
        <Shell store={store} />
        <View class="absolute bottom-0 left-0 flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-1 w-1" />}
          </Each>
        </View>
      </View>
    )}
  </Window>
));

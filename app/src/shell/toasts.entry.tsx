// Test entry: the shell over a 0.50 mock host (MockBackend.v50(): worker-1 waits on a permission
// prompt, so its agent page shows an approval card), for the toast placement tests (toasts.test.tsx).
import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../store";
import { Shell, shellEntered } from "./Shell";
import type { Nav } from "./nav";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v50();
const store = setStore(backend, FAST);
let nav: Nav | null = null;

const hooks: Record<string, () => void> = {
  "hook-connect": () => {
    shellEntered.set(true);
    void store.connect("devbox", "app").catch(() => {});
  },
  // worker-3 (working since connect) finishes: a real finish, so a toast.
  "hook-work-w3": () => backend.setAgentStatus("w1:p4", "working"),
  "hook-done-w3": () => backend.setAgentStatus("w1:p4", "done"),
  "hook-hide-sidebar": () => nav?.sidebarOpen.set(false),
  // 0.53: candi's own toast about worker-3's pane (host.notify, source candi).
  "hook-candi-done-w3": () =>
    backend.emit({ type: "host", what: "notify", raw: { source: "candi", client: "candi", title: "worker-3 finished", toast: "finished", workspace: "w1", pane: "w1:p4", at_ms: Date.now() } }),
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1">
        <Shell store={store} onNav={(n) => (nav = n)} />
        <View class="absolute bottom-0 right-0 flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-1 w-1" />}
          </Each>
        </View>
      </View>
    )}
  </Window>
));

// Test entry: a host confirm is already pending when the app connects (API_GAPS #19).
// The store seeds it from pending_confirms; the Inbox shows it like a live one, once
// (inbox.test.tsx "a confirm pending before connect").
import { mount, signal, View, Text } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, mockData, setStore } from "../../store";
import type { LayoutClass, ShellApi } from "../types";
import { InboxScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const CONFIRM = { id: "c0", tool: "pane_send", why: "type into a shell", pane: "w1:p3", client: "phone", secs: 600, at_ms: Date.now() };
const data = mockData();
data.confirms = [CONFIRM];
const backend = new MockBackend(data);
const store = setStore(backend, FAST);
void store.connect("devbox");
const received = signal(0);
store.onEvents(() => received.set(store.recentEvents().length));

const shell: ShellApi = {
  open: () => {},
  back: () => {},
  layout: (): LayoutClass => "desktop",
  inspect: () => {},
  openPalette: () => {},
};

const hooks: Record<string, () => void> = {
  "hook-repeat": () => backend.emit({ type: "host", what: "confirm_pending", raw: CONFIRM }),
  "hook-resolve": () => backend.emit({ type: "host", what: "confirm_resolved", raw: { id: "c0", tool: "pane_send", outcome: "confirmed" } }),
  "hook-reset": () => backend.reset(),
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
          <Text testID="received" class="text-foreground text-[8px]">{String(received())}</Text>
        </View>
        <InboxScreen store={store} shell={shell} item={{ kind: "view", view: "inbox" }} />
      </View>
    )}
  </Window>
));

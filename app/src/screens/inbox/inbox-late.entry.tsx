// Test entry: the Inbox mounts late, after the store already received a host
// confirm (inbox.test.tsx "a confirm pending before mount"). The Inbox must
// pick it up from the store's replayed event buffer, once.
import { mount, signal, View, Text } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import type { LayoutClass, ShellApi } from "../types";
import { InboxScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = new MockBackend();
const store = setStore(backend, FAST);
void store.connect("devbox");

const shell: ShellApi = {
  open: () => {},
  back: () => {},
  layout: (): LayoutClass => "desktop",
  inspect: () => {},
  openPalette: () => {},
};

const CONFIRM = { id: "c9", tool: "pane_send", why: "type into a shell", pane: "w1:p3", client: "phone", secs: 600 };
const mounted = signal(false);
const received = signal(0);
store.onEvents(() => received.set(store.recentEvents().length));

const hooks: Record<string, () => void> = {
  "hook-confirm": () => backend.emit({ type: "host", what: "confirm_pending", raw: CONFIRM }),
  "hook-mount": () => mounted.set(true),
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
          <If when={store.online() && store.board()}>
            <Text testID="online" class="text-foreground text-[8px]">online</Text>
          </If>
          <Text testID="received" class="text-foreground text-[8px]">{String(received())}</Text>
        </View>
        <If when={mounted()}>
          <InboxScreen store={store} shell={shell} item={{ kind: "view", view: "inbox" }} />
        </If>
      </View>
    )}
  </Window>
));

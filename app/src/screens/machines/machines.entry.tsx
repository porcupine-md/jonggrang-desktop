// Test entry: the machines screens over the offline mock store, with a fake
// shell that records navigation (machines.test.tsx).
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, mockData, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { MachinePage, MachinesScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = new MockBackend(mockData());
backend.latency = 150; // long enough for the test to see "waiting for approval"
const store = setStore(backend, FAST);

const current = signal<NavItem>({ kind: "view", view: "machines" });
const layout = signal<LayoutClass>("desktop");
const shell: ShellApi = {
  open: (item) => current.set(item),
  back: () => current.set({ kind: "view", view: "machines" }),
  layout: () => layout(),
  inspect: () => {},
  openPalette: () => {},
};

function Harness() {
  return (
    <View class="flex-1 bg-background">
      <View class="h-6 flex-row gap-2">
        <Text testID="harness-current" class="text-foreground">{itemKey(current())}</Text>
        <View testID="harness-mobile" role="button" onPress={() => layout.set(layout() === "mobile" ? "desktop" : "mobile")}>
          <Text class="text-foreground">{layout()}</Text>
        </View>
        <View testID="harness-fail-pair" role="button" onPress={() => (backend.failures.pair = "pairing code expired")}>
          <Text class="text-foreground">fail</Text>
        </View>
        <View testID="harness-home" role="button" onPress={() => shell.back()}>
          <Text class="text-foreground">home</Text>
        </View>
      </View>
      <If when={current().kind === "view"} else={<MachinePage store={store} shell={shell} item={current()} />}>
        <MachinesScreen store={store} shell={shell} item={current()} />
      </If>
    </View>
  );
}

mount(() => <Window id="main">{() => <Harness />}</Window>);

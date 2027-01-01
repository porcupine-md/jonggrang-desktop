// Test entry: the first-run screen (../firstrun) over the offline mock store,
// with a fake shell that records navigation (firstrun.test.tsx).
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, mockData, setStore } from "../../store";
import { FirstRun } from "../firstrun";
import { itemKey, type NavItem, type ShellApi } from "../types";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50, projectTeamsMinMs: 0 };
const backend = new MockBackend(mockData());
backend.latency = 60;
backend.sshFailures = {
  "me@nojg": "[jonggrang_missing] jonggrang is not installed on the host (not on PATH, nor ~/.local/bin/jonggrang)",
};
// A second project on the host, not running (no team): picked inline, "no agents" unknown.
backend.data.projects.projects.push({ name: "docs", path: "/home/me/code/docs", running: false, last_used: 1 });
const store = setStore(backend, FAST);

const current = signal<string>("-");
const ran = signal<string>("-");
const shell: ShellApi = {
  open: (item: NavItem) => current.set(itemKey(item)),
  back: () => {},
  layout: () => "desktop",
  inspect: () => {},
  openPalette: () => {},
};
const localFound = () => {
  backend.localFound = true;
  void store.refreshMachines();
};

function Harness() {
  return (
    <View class="flex-1 bg-background">
      <View class="min-h-6 flex-row flex-wrap gap-2">
        <Text testID="harness-current" class="text-foreground">{current()}</Text>
        <Text testID="harness-ran" class="text-foreground">{ran()}</Text>
        <View testID="harness-local" role="button" onPress={localFound}>
          <Text class="text-foreground">local</Text>
        </View>
      </View>
      <FirstRun store={store} shell={shell} runInTerminal={(cmd) => ran.set(cmd)} />
    </View>
  );
}

mount(() => <Window id="main">{() => <Harness />}</Window>);

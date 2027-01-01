// Test entry: the machines screens over the offline mock store, with a fake
// shell that records navigation (machines.test.tsx).
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MOCK_TOOLS, MockBackend, mockData, setStore, type PairRequest } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { MachinePage, MachinesScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = new MockBackend(mockData());
backend.latency = 150;
backend.pairStepMs = 400; // long enough for the test to see "waiting for approval" and press Cancel
backend.savedSsh = [{ id: "p1", label: "gpu", target: "me@gpu.lan", session: "main", enabled: true }];
backend.sshFailures = {
  "me@bad": "[ssh_auth] ssh me@bad: login refused. The app runs ssh with BatchMode (no password prompt) (stderr: me@bad: Permission denied (publickey).)",
  "me@nojg": "[jonggrang_missing] jonggrang is not installed on the host (not on PATH, nor ~/.local/bin/jonggrang)",
  "me@noinst": "[jonggrang_missing] jonggrang is not installed on the host (not on PATH, nor ~/.local/bin/jonggrang)",
};
// `jonggrang machine install` (0.53): me@noinst fails; a successful install makes the next connect work.
backend.installs = { "me@noinst": "refused by the host: [install_failed] ssh me@noinst: connection reset by peer" };
const machineInstall = backend.machineInstall.bind(backend);
backend.machineInstall = async (target: string) => {
  const r = await machineInstall(target);
  delete backend.sshFailures[target.trim()];
  return r;
};
const store = setStore(backend, FAST);
/** A local jonggrang appears: "This computer" is listed. */
const localFound = () => {
  backend.localFound = true;
  void store.loadSshSuggestions();
  void store.refreshMachines();
};
/** Acts like a mobile build: ssh/local are unsupported. */
const mobileBuild = () => {
  backend.stdioSupported = false;
  void store.loadSshSuggestions();
};

// The mock declines code "bad" and expires "old"; a typed code is 8 upper-case
// characters, so the harness picks the outcome of the next pairing instead.
const outcome = signal<"approve" | "deny" | "expire">("approve");
const pairWithProgress = backend.pairWithProgress.bind(backend);
backend.pairWithProgress = (how: PairRequest, onStep) => {
  const o = outcome();
  const code = o === "deny" ? "bad" : o === "expire" ? "old" : null;
  return pairWithProgress(code && "code" in how ? { ...how, code } : how, onStep);
};
/** Acts like a 0.47 host: no grant at initialize, no 0.48 tools. */
const oldHost = () => {
  backend.grantValue = null;
  backend.tools = MOCK_TOOLS.filter((t) => !["host_info", "layout_get", "mark_seen", "split_resize", "review_list", "session_create", "session_rename", "session_kill"].includes(t));
};

const palette = signal(0);
const settings = signal(0);
const current = signal<NavItem>({ kind: "view", view: "machines" });
const layout = signal<LayoutClass>("desktop");
const shell: ShellApi = {
  open: (item) => current.set(item),
  back: () => current.set({ kind: "view", view: "machines" }),
  layout: () => layout(),
  inspect: () => {},
  openPalette: () => palette.set(palette() + 1),
  // As the mobile shell gives a tab root: the screen draws the gear beside its title.
  openSettings: () => settings.set(settings() + 1),
};

function Harness() {
  return (
    <View class="flex-1 bg-background">
      <View class="min-h-6 flex-row flex-wrap gap-2">
        <Text testID="harness-current" class="text-foreground">{itemKey(current())}</Text>
        <Text testID="harness-palette" class="text-foreground">{String(palette())}</Text>
        <Text testID="harness-settings" class="text-foreground">{String(settings())}</Text>
        <View testID="harness-mobile" role="button" onPress={() => layout.set(layout() === "mobile" ? "desktop" : "mobile")}>
          <Text class="text-foreground">{layout()}</Text>
        </View>
        <View testID="harness-deny-pair" role="button" onPress={() => outcome.set("deny")}>
          <Text class="text-foreground">deny</Text>
        </View>
        <View testID="harness-expire-pair" role="button" onPress={() => outcome.set("expire")}>
          <Text class="text-foreground">expire</Text>
        </View>
        <View testID="harness-old-host" role="button" onPress={oldHost}>
          <Text class="text-foreground">old host</Text>
        </View>
        <View testID="harness-local" role="button" onPress={localFound}>
          <Text class="text-foreground">local</Text>
        </View>
        <View testID="harness-mobile-build" role="button" onPress={mobileBuild}>
          <Text class="text-foreground">mobile build</Text>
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

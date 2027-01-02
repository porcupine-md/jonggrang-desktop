// Shared by the first-run test entries (firstrun.test.tsx): FirstRun over a mock
// store on "this computer" (jonggrang found), with a fake shell and hooks that
// change what harness_status reports.
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { type MockBackend, setStore } from "../../store";
import { itemKey, type NavItem, type ShellApi } from "../types";
import { FirstRun } from "./FirstRun";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50, projectTeamsMinMs: 0 };

export function mountFirstRun(backend: MockBackend): void {
  backend.localFound = true;
  const store = setStore(backend, FAST);
  const current = signal("-");
  const shell: ShellApi = {
    open: (item: NavItem) => current.set(itemKey(item)),
    back: () => {},
    layout: () => "desktop",
    inspect: () => {},
    openPalette: () => {},
  };
  const hooks: Record<string, () => void> = {
    // pi signs out on the host (harness_status logged_in false); Re-check reads it.
    "hook-pi-out": () => {
      backend.harnesses = backend.harnesses.map((h) => (h.harness === "pi" ? { ...h, logged_in: false } : h));
    },
  };
  mount(() => (
    <Window id="main">
      {() => (
        <View class="flex-1 bg-background">
          <View class="min-h-6 flex-row gap-2">
            <Text testID="harness-current" class="text-foreground">{current()}</Text>
            <Each of={Object.keys(hooks)}>
              {(k) => (
                <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-4 w-4">
                  <Text class="text-foreground">·</Text>
                </View>
              )}
            </Each>
          </View>
          <FirstRun store={store} shell={shell} jonggrangPath={() => "/home/me/.local/bin/jonggrang"} />
        </View>
      )}
    </Window>
  ));
}

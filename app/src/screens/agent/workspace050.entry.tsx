// Test entry: the agent workspace over a 0.50 host (MockBackend.v50(): agent
// state and needs_input with answer keys, context tokens / budget on
// team_status, agent_interrupt). The 0.49 side is ../panes/workspace.entry.tsx
// (MockBackend.v4()). pick-* switch the agent; `calls` records the host calls.
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem } from "../types";
import { AgentScreen, type PaneHostApi } from "../panes";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v50();
const store = setStore(backend, {
  ...FAST,
  model: { quietMs: 30, tickMs: 50, recheckMs: 100, workingWindowMs: 300, notify: () => {}, setBadge: () => {} },
});
void store.connect("devbox", "app");

const opened = signal<string[]>([]);
const shell: PaneHostApi = {
  open: (item: NavItem) => opened.set([...opened(), itemKey(item)]),
  back: () => {},
  layout: (): LayoutClass => "desktop",
  inspect: () => {},
  openPalette: () => {},
  openTask: () => {},
};

const calls = signal("");
const METHODS = ["paneKeys", "paneSend", "agentPrompt", "agentInterrupt"];
setInterval(() => {
  const s = METHODS.flatMap((m) => backend.callsOf(m).map((c) => `${m}${JSON.stringify(c)}`)).join("\n");
  if (s !== calls()) calls.set(s);
}, 30);

const agent = signal("worker-1");
const hooks: Record<string, () => void> = {
  "pick-worker-1": () => agent.set("worker-1"),
  "pick-worker-2": () => agent.set("worker-2"),
  "pick-worker-3": () => agent.set("worker-3"),
  "pick-lead": () => agent.set("lead"),
  // worker-3's pane: still in its turn, then the interrupt shows (the host keeps `working`).
  "w3-spinner": () => backend.setPaneText("w1:p4", "✻ Working… (3s · esc to interrupt)"),
  "w3-interrupted": () => backend.setPaneText("w1:p4", "  ⎿  Interrupted · What should Claude do instead?\n❯ "),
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
          <Text testID="calls" class="text-foreground text-[8px]">{calls()}</Text>
        </View>
        <Each of={[agent()]}>
          {(name) => <AgentScreen store={store} shell={shell} item={{ kind: "agent", name: name(), project: "app", machine: "devbox" }} />}
        </Each>
      </View>
    )}
  </Window>
));

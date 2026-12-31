// Test entry: InboxScreen over the mock store with a recording shell (inbox.test.tsx).
import { effect, mount, signal, View, Text, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { InboxScreen, observeStatuses } from "./index";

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
  // A phone tab root gets this from the mobile shell: the gear sits beside the large title.
  openSettings: () => opened.set([...opened(), "settings"]),
};

// Test hooks: the test drives the mock host through these buttons.
const hooks: Record<string, () => void> = {
  "hook-block-w1": () => backend.emit({ type: "agent_status", pane: "w1:p2", status: "blocked" }),
  "hook-block-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "blocked" }),
  "hook-seen": () => {
    // team_status last_seen (Unix seconds): every agent was last seen 4 minutes ago.
    for (const a of backend.data.board.agents) {
      Object.assign(a, { last_seen: Math.floor(Date.now() / 1000) - 240 });
      backend.ledger("agent", "updated", undefined, a.name);
    }
  },
  "hook-done-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "done" }),
  "hook-confirm-w2": () => backend.emit({ type: "host", what: "confirm_pending", raw: { id: "c1", tool: "pane_send", why: "type into a shell", pane: "w1:p3", client: "phone", secs: 60 } }),
  "hook-resolve-w2": () => backend.emit({ type: "host", what: "confirm_resolved", raw: { id: "c1", tool: "pane_send", outcome: "confirmed" } }),
  "hook-notify": () => backend.emit({ type: "host", what: "notify", raw: { title: "Build done", body: "all green", client: "ci" } }),
  "hook-summary-w1": () => {
    const a = backend.data.board.agents.find((x) => x.name === "worker-1")!;
    Object.assign(a, { harness: "claude", model: "claude-sonnet-5-5", task: "openapi", usage: { input: 150000, output: 32400, tokens: 182400, cost_usd: 1.2 } });
    backend.ledger("agent", "updated", undefined, "worker-1");
  },
  "hook-text-w1": () => backend.setPaneText("w1:p2", "worker-1: allow rm -rf build/? (y/n)\n"),
  "hook-claude-w1": () =>
    backend.setPaneText(
      "w1:p2",
      "● Hi! The calculator tests pass.\n\n╭────────╮\n│ >      │\n╰────────╯\n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n",
    ),
};

// The shell's Toasts records status changes (row ages); no shell here, so record them the same way.
effect(() => {
  store.agents();
  store.panes();
  observeStatuses(store);
});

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

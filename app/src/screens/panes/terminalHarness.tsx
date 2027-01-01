// Test harness: a plain shell pane (w2:p1) through AgentScreen on the desktop, the
// framed terminal in focus mode (terminal.test.tsx). `?047` in the harness options
// makes the mock refuse the pane stream, so the pane is polled (stdio host).
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import type { NavItem } from "../types";
import { AgentScreen, type PaneHostApi } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };

export function mountTerminal(opts: { poll?: boolean } = {}) {
  const mock = new MockBackend();
  mock.setPaneText("w2:p1", "$ ls\nsrc  target\n$ ");
  if (opts.poll) {
    mock.paneStream = (pane, onEvent) => {
      mock.calls.push(["paneStream", [pane]]);
      setTimeout(() => onEvent({ type: "error", message: "unsupported: unknown tool: pane_watch" }), 5);
      return () => {};
    };
  }
  const store = setStore(mock, FAST);
  void store.connect("devbox", "app");
  const log = signal<string[]>([]);
  const record = (s: string) => log.set([...log(), s]);
  const shell: PaneHostApi = {
    open: (item: NavItem, mode?: string) => record(`open:${item.kind}:${mode ?? ""}`),
    back: () => record("back"),
    layout: () => "desktop",
    inspect: () => record("inspect"),
    openPalette: () => record("palette"),
  };
  const item: NavItem = { kind: "agent", name: "zsh", pane: "w2:p1", project: "app", machine: "devbox" };
  mount(() => (
    <Window id="main">
      {() => (
        <View class="flex-1 flex-col bg-background">
          <View class="flex-row gap-1">
            <View
              testID="ctl-calls"
              role="button"
              onPress={() => record(mock.calls.filter(([m]) => /^pane(Send|Keys|ReadAnsi)/.test(m)).map(([m, a]) => `${m}(${JSON.stringify(a)})`).join("|"))}>
              <Text class="text-foreground">calls</Text>
            </View>
            <View testID="ctl-clear" role="button" onPress={() => (mock.calls.length = 0)}>
              <Text class="text-foreground">clear</Text>
            </View>
          </View>
          <Text testID="shell-log" class="text-xs text-foreground">{log().join("\n")}</Text>
          <AgentScreen store={store} shell={shell} item={item} />
        </View>
      )}
    </Window>
  ));
}

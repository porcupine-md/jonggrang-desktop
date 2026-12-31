// Test entry: AgentScreen over the mock store with a recording shell stub
// (panes.test.tsx). The item comes from `?agent=` style storage key `item`.
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import type { NavItem, ShellApi } from "../types";
import { AgentScreen } from "./index";
import { CLAUDE_TEXT } from "./fixtures";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
export const mock = new MockBackend();
mock.setPaneText("w1:p2", "$ cargo test\n   Compiling app v0.1.0\n> Allow edit to src/lib.rs? (y/n)\n");
mock.data.board.tasks[1].assignee = "worker-1"; // api-auth (approval) → worker-1 can be approved
mock.data.board.tasks[1].status = "approval";
const store = setStore(mock, FAST);
void store.connect("devbox", "app");

const log = signal<string[]>([]);
const record = (s: string) => log.set([...log(), s]);
const layout = computed(() => {
  const w = windowSize().width;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
});
const shell: ShellApi = {
  open: (item: NavItem, mode?: string) => record(`open:${item.kind === "agent" ? item.name : item.kind}:${mode ?? ""}`),
  back: () => record("back"),
  layout: () => layout(),
  inspect: (item) => record(`inspect:${item?.kind ?? "none"}`),
  openPalette: () => record("palette"),
};
const item: NavItem = { kind: "agent", name: "worker-1", project: "app", machine: "devbox" };

/** Mock controls the test presses (the test runs in another engine). */
function Controls() {
  return (
    <View class="flex-row gap-1">
      <View testID="ctl-calls" role="button" onPress={() => record(mock.calls.filter(([m]) => /^(pane|agent|review)/.test(m)).map(([m, a]) => `${m}(${JSON.stringify(a)})`).join("|"))}>
        <Text class="text-foreground">calls</Text>
      </View>
      <View testID="ctl-text" role="button" onPress={() => mock.setPaneText("w1:p2", "worker-1: all tests pass\n")}>
        <Text class="text-foreground">text</Text>
      </View>
      <View testID="ctl-claude" role="button" onPress={() => mock.setPaneText("w1:p2", CLAUDE_TEXT)}>
        <Text class="text-foreground">claude</Text>
      </View>
      <View testID="ctl-fail-prompt" role="button" onPress={() => (mock.failures.agentPrompt = "worker-1 is not running")}>
        <Text class="text-foreground">failprompt</Text>
      </View>
      <View testID="ctl-readonly" role="button" onPress={() => mock.setConn({ mode: "read-only" })}>
        <Text class="text-foreground">ro</Text>
      </View>
    </View>
  );
}

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col bg-background">
        <Controls />
        <Text testID="shell-log" class="text-xs text-foreground">{log().join("\n")}</Text>
        <AgentScreen store={store} shell={shell} item={item} />
      </View>
    )}
  </Window>
));

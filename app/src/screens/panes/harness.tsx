// Test harness: AgentScreen (as a host-split pane: the v3 AgentView) over the mock store with a recording shell stub
// (panes.test.tsx). `mountPanes({ host047: true })` makes the mock refuse the
// pane stream like a 0.47 host (panes047.entry.tsx).
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import type { NavItem } from "../types";
import { AgentScreen, type PaneHostApi } from "./index";
import { CLAUDE_MENU, CLAUDE_TEXT } from "./fixtures";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
export function mountPanes(opts: { host047?: boolean } = {}) {
const mock = new MockBackend();
mock.setPaneText("w1:p2", "$ cargo test\n   Compiling app v0.1.0\n> Allow edit to src/lib.rs? (y/n)\n");
mock.data.board.tasks[1].assignee = "worker-1"; // api-auth (approval) → worker-1 can be approved
mock.data.board.tasks[1].status = "approval";
const p2 = mock.data.panes.find((p) => p.id === "w1:p2");
if (p2) p2.unseen = true; // shown → mark_seen
if (opts.host047) {
  mock.paneStream = (pane, onEvent) => {
    mock.calls.push(["paneStream", [pane]]);
    setTimeout(() => onEvent({ type: "error", message: "unsupported: unknown tool: pane_watch" }), 5);
    return () => {};
  };
}
const store = setStore(mock, FAST);
void store.connect("devbox", "app");
/** New pane content: streamed (clear screen, then the text) and for pane_read. */
const show = (text: string) => {
  mock.setPaneText("w1:p2", "");
  mock.appendPane("w1:p2", "\x1b[3J\x1b[H\x1b[2J" + text);
  mock.setPaneText("w1:p2", text);
};

const log = signal<string[]>([]);
const record = (s: string) => log.set([...log(), s]);
const layout = computed(() => {
  const w = windowSize().width;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
});
// A focused pane of a host split: AgentScreen keeps the v3 AgentView there, which
// these tests cover (the v4 workspace has its own entry: workspace.entry.tsx).
const shell: PaneHostApi = {
  hostSplit: true,
  paneFocused: () => true,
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
      <View testID="ctl-calls" role="button" onPress={() => record(mock.calls.filter(([m]) => /^(pane|agent|review|mark)/.test(m)).map(([m, a]) => `${m}(${JSON.stringify(a)})`).join("|"))}>
        <Text class="text-foreground">calls</Text>
      </View>
      <View testID="ctl-text" role="button" onPress={() => show("worker-1: all tests pass\n")}>
        <Text class="text-foreground">text</Text>
      </View>
      <View testID="ctl-claude" role="button" onPress={() => show(CLAUDE_TEXT)}>
        <Text class="text-foreground">claude</Text>
      </View>
      <View testID="ctl-menu" role="button" onPress={() => show(CLAUDE_MENU)}>
        <Text class="text-foreground">menu</Text>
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
}

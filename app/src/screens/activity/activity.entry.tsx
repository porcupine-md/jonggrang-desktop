// Test entry: ActivityScreen over the mock store with a recording shell (activity.test.tsx).
import { mount, signal, View, Text, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { activityFeed, ActivityScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
export const backend = new MockBackend();
backend.data.extras = {
  boards: {},
  diffs: {},
  files: {},
  memory: [],
  prompts: {},
  report: {
    since: "2026-01-02T09:00:00Z",
    tasks: [{ id: "docs", title: "Write docs", agent: "worker-1", status: "done", commit: "2f8b6d4a91c0e3f7", done_at: "2026-01-02T10:00:00Z" }],
  },
};
const store = setStore(backend, FAST);
void store.connect("devbox");

const width = () => windowSize().width;
const opened = signal<string[]>([]);
const shell: ShellApi = {
  open: (item: NavItem, mode?: string) => opened.set([...opened(), `${itemKey(item)}${mode ? `@${mode}` : ""}`]),
  back: () => {},
  layout: (): LayoutClass => (width() < 640 ? "mobile" : width() < 1024 ? "tablet" : "desktop"),
  inspect: () => {},
  openPalette: () => {},
};

// Test hooks: the test drives the mock host through these buttons.
const hooks: Record<string, () => void> = {
  "hook-block-w1": () => backend.setAgentStatus("w1:p2", "blocked"),
  "hook-task-done": () => backend.setTaskStatus("login-form", "done"),
  "hook-approve": () => backend.ledger("review", "approved", "api-auth", "worker-2"),
  "hook-clear": () => activityFeed(store).clear(),
  "hook-lease": () => backend.ledger("lease", "released", "login-form", "worker-1"),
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
          <Text testID="opened" class="text-foreground text-[8px]">{opened().join(" ")}</Text>
          <Text testID="detail" class="text-foreground text-[8px]">{store.taskDetail()?.id ?? ""}</Text>
        </View>
        <ActivityScreen store={store} shell={shell} item={{ kind: "view", view: "activity" }} />
      </View>
    )}
  </Window>
));

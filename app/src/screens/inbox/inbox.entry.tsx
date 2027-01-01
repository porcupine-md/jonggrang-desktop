// Test entry: the v4 InboxScreen over MockBackend.v4() with a recording shell and task opener (inbox.test.tsx).
import { mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore, V4_SCREENS } from "../../store";
import { itemKey, type LayoutClass, type NavItem, type ShellApi } from "../types";
import { InboxScreen, setInboxTaskOpener } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v4();
const store = setStore(backend, {
  ...FAST,
  model: { quietMs: 30, tickMs: 50, recheckMs: 100, workingWindowMs: 300, notify: () => {}, setBadge: () => {} },
});
void store.connect("devbox", "app");

const opened = signal<string[]>([]);
const rec = (s: string) => opened.set([...opened(), s]);
const width = () => windowSize().width;
const shell: ShellApi = {
  open: (item: NavItem, mode?: string) => rec(`${itemKey(item)}${mode ? `@${mode}` : ""}`),
  back: () => {},
  layout: (): LayoutClass => (width() < 640 ? "mobile" : width() < 1024 ? "tablet" : "desktop"),
  inspect: () => {},
  openPalette: () => rec("palette"),
};
setInboxTaskOpener((id, o) => rec(`task:${id}:${o?.tab ?? ""}`));

// The backend calls the screen made, as text the test reads.
const calls = signal("");
const METHODS = ["paneKeys", "paneSend", "agentPrompt", "reviewApprove", "taskRetry", "markSeen"];
setInterval(() => {
  const s = METHODS.flatMap((m) => backend.callsOf(m).map((c) => `${m}${JSON.stringify(c)}`)).join("\n");
  if (s !== calls()) calls.set(s);
}, 30);

// Hooks: the test drives the mock host through these buttons.
const hooks: Record<string, () => void> = {
  // worker-1 answers its permission box in the terminal: the box leaves the screen.
  "hook-answer-w1": () => {
    backend.setPaneText("w1:p2", V4_SCREENS.working);
    backend.appendPane("w1:p2", "● Cleared.\n");
  },
  // Later (the test moves the pointer over the list meanwhile): worker-1 answers its box.
  "hook-answer-w1-later": () => void setTimeout(() => hooks["hook-answer-w1"](), 300),
  // Later: worker-1's box is answered and it asks another permission (a new prompt, same agent).
  "hook-w1-new-prompt-later": () =>
    void setTimeout(() => backend.setPaneText("w1:p2", V4_SCREENS.permission.replaceAll("rm -rf target/ node_modules/.cache", "cargo clean --release")), 300),
  // billing leaves review (retried elsewhere).
  "hook-billing-queued": () => backend.setTaskStatus("billing", "queued", "task", "retried"),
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
          <Text testID="calls" class="text-foreground text-[8px]">{calls()}</Text>
        </View>
        <InboxScreen store={store} shell={shell} item={{ kind: "view", view: "inbox" }} />
      </View>
    )}
  </Window>
));

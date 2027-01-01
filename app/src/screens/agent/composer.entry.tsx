// Test entry: the v5 composer (design/v5-GAPS.md §1.5, §11) over
// MockBackend.v4() (composer.test.tsx). The top composer is worker-3's
// workspace composer (busy, bypass mode on screen) with the store; the second
// is a bare one with the host's token numbers; the third is the Board's ⌘L
// dock to the lead. `opened` records View presses, `calls` the host calls.
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { V4_SCREENS } from "../../store";
import { requestComposerFocus } from "../../shell/menu";
import { Composer } from "./Composer";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v4();
const store = setStore(backend, {
  ...FAST,
  model: { quietMs: 30, tickMs: 50, recheckMs: 100, workingWindowMs: 300, notify: () => {}, setBadge: () => {} },
});
void store.connect("devbox", "app");
store.watchPane("w1:p4");

const opened = signal<string[]>([]);
const sentSelf = signal<string[]>([]);
const typed = signal<string[]>([]);
const dock = signal(true);

const calls = signal("");
const METHODS = ["paneKeys", "paneSend", "agentPrompt", "agentInterrupt"];
let keys = 0;
setInterval(() => {
  const s = METHODS.flatMap((m) => backend.callsOf(m).map((c) => `${m}${JSON.stringify(c)}`)).join("\n");
  if (s !== calls()) calls.set(s);
  // Claude Code cycles its mode on shift+tab: the first press leaves bypass for the default mode.
  const n = backend.callsOf("paneKeys").length;
  if (n !== keys) {
    keys = n;
    backend.setPaneText("w1:p4", V4_SCREENS.working.replace(/ {2}⏵⏵ bypass permissions on \(shift\+tab to cycle\)/, "  ? for shortcuts"));
  }
}, 30);

const busy = () => !!store.agentView("worker-3")?.busy;

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col gap-3 p-4">
        <View class="flex-row gap-2">
          <View testID="hook-focus" role="button" onPress={requestComposerFocus} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <Text testID="opened" class="text-foreground text-[8px]">{opened().join(" ")}</Text>
          <Text testID="self" class="text-foreground text-[8px]">{sentSelf().join(" | ")}</Text>
          <Text testID="typed" class="text-foreground text-[8px]">{typed().join(" | ")}</Text>
          <Text testID="calls" class="text-foreground text-[8px]">{calls()}</Text>
        </View>
        <Composer
          agent="worker-3"
          harness="claude"
          busy={busy()}
          contextUsed={0.3}
          store={store}
          send={async (t) => (sentSelf.set([...sentSelf(), t]), "sent")}
          typeToTerminal={async (t) => void typed.set([...typed(), t])}
          stop={() => void store.stopAgent("worker-3")}
          files={async () => ["src/api/routes.ts", "src/api/client.ts", "README.md"]}
          onViewAgent={(a) => opened.set([...opened(), a])}
        />
        <Composer
          testID="bare"
          agent="worker-9"
          harness="pi"
          busy={false}
          model="gpt-5"
          tokens={124000}
          budget={200000}
          send={async () => "sent"}
          typeToTerminal={async () => {}}
          stop={() => {}}
        />
        <If when={dock()}>
          <Composer
            testID="board-dock"
            agent="lead"
            recipient="lead"
            prefix="to"
            harness="claude"
            busy={false}
            mini={false}
            store={store}
            send={(t) => store.prompt("lead", t)}
            typeToTerminal={(t) => store.typeToPane("lead", t)}
            stop={() => {}}
            onClose={() => dock.set(false)}
          />
        </If>
      </View>
    )}
  </Window>
));

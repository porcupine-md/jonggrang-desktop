// Test entry: the v5 composer (design/v5-GAPS.md §1.5, §11) over
// MockBackend.v4() (composer.test.tsx). The top composer is worker-3's
// workspace composer (busy, bypass mode on screen) with the store; the second
// is a bare one with the host's token numbers; the third is the Board's ⌘L
// dock to the lead. `opened` records View presses, `calls` the host calls.
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { markDelivered, MockBackend, setStore } from "../../store";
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
    backend.setPaneText("w1:p4", screen(V4_SCREENS.working).replace(/ {2}⏵⏵ bypass permissions on \(shift\+tab to cycle\)/, "  ? for shortcuts"));
  }
}, 30);

// `/model X` typed into worker-3's pane: Claude Code answers under the prompt (the screen
// parser's `❯ /model opus` + `⎿ Set model to …`), unless `no-confirm` turned that off.
const FRIENDLY: Record<string, string> = { opus: "Opus 5.5", sonnet: "Sonnet 5.5", haiku: "Haiku 5.5" };
let extra = "";
let confirm = true;
let answers = 0;
// The footer changes with each answer (as the spinner's timer does on a real host), so the
// transcript cache, which anchors on the screen's unchanged tail, sees the new lines.
const screen = (base: string) => base.replace("· Reticulating", `${extra}· Reticulating`).trimEnd() + (answers ? ` · ${answers}` : "");
const typeToTerminal = async (t: string) => {
  typed.set([...typed(), t]);
  const m = /^\/model (\w+)$/.exec(t);
  if (m && confirm) {
    answers++;
    extra += `❯ /model ${m[1]}\n  ⎿  Set model to ${FRIENDLY[m[1]] ?? m[1]} and saved as your default for new sessions\n\n`;
    backend.setPaneText("w1:p4", screen(V4_SCREENS.working));
  }
};
// `footer-plan`: the agent reports plan mode by itself (no click in the app).
const footerPlan = () => backend.setPaneText("w1:p4", screen(V4_SCREENS.working).replace(/⏵⏵ bypass permissions on/, "⏸ plan mode on"));

const busy = () => !!store.agentView("worker-3")?.busy;

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col gap-3 p-4">
        <View class="flex-row gap-2">
          <View testID="hook-focus" role="button" onPress={requestComposerFocus} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="no-confirm" role="button" onPress={() => (confirm = false)} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="footer-plan" role="button" onPress={footerPlan} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          {/* v6 F1: the host refuses the lead's prompts ("not ready"), then takes them again. */}
          <View testID="lead-blocked" role="button" onPress={() => (backend.failures.agentPrompt = "agent in w1:p1 is not ready (blocked); nothing was sent")} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="lead-ready" role="button" onPress={() => delete backend.failures.agentPrompt} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="lead-broken" role="button" onPress={() => (backend.failures.agentPrompt = "connection lost")} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="toggle-dock" role="button" onPress={() => dock.set(!dock())} class="h-4 w-4">
            <Text class="text-foreground">·</Text>
          </View>
          <View testID="deliver-lead" role="button" onPress={() => markDelivered(store.currentProject() ?? null, "lead", "ship the search task")} class="h-4 w-4">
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
          typeToTerminal={typeToTerminal}
          modelConfirmMs={400}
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
            onViewAgent={(a) => opened.set([...opened(), a])}
            queueSlot
          />
        </If>
      </View>
    )}
  </Window>
));

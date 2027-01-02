// Test entry: the whole shell over a 0.53 host (MockBackend.v53()) with the lead's harness and
// pane switchable (leadpage.test.tsx). The lead page must look like a worker page for every
// harness: Conversation, Terminal, composer, rail; the Conversation is the host transcript when
// the harness has one (claude), else the pane's output (pi, codex, opencode, gemini).
import { mount, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { draftKey, MockBackend, setDraft, setStore, type AgentSummary } from "../../store";
import { Shell, shellEntered } from "../../shell/Shell";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v53();
const store = setStore(backend, {
  ...FAST,
  model: { quietMs: 30, tickMs: 50, recheckMs: 100, workingWindowMs: 300, notify: () => {}, setBadge: () => {} },
});

const lead = () => backend.data.board.agents.find((a) => a.name === "lead") as AgentSummary;
const leadPane = () => backend.data.panes.find((p) => p.agent?.name === "lead");
const setHarness = (h: string) => {
  Object.assign(lead(), { kind: h, harness: h });
  const p = leadPane();
  if (p?.agent) Object.assign(p.agent, { harness: h });
  // claude keeps a host transcript; the others answer supported: false.
  if (h === "claude") backend.transcripts.lead = [
    { id: "l1", kind: "user", text: "Plan the login feature." },
    { id: "l2", kind: "assistant", text: "I'll split it into two tasks." },
  ];
  else delete backend.transcripts.lead;
};

const LONG = `Build ${"a very long goal with-no-breaks-".repeat(20)}\n${"line\n".repeat(30)}end`;

const hooks: Record<string, () => void> = {
  "hook-connect": () => {
    shellEntered.set(true);
    void store.connect("devbox").catch(() => {});
  },
  "hook-claude": () => setHarness("claude"),
  "hook-pi": () => setHarness("pi"),
  "hook-codex": () => setHarness("codex"),
  "hook-opencode": () => setHarness("opencode"),
  "hook-gemini": () => setHarness("gemini"),
  // pi with a host transcript that has no events yet (0.53 reads pi: supported, empty).
  "hook-pi-empty-tx": () => {
    setHarness("pi");
    backend.transcripts.lead = [];
  },
  // A pane with no output at all (a lead that has just started).
  "hook-pane-empty": () => {
    const p = leadPane();
    if (p) backend.setPaneText(p.id, "");
  },
  // A long draft in the lead's composer.
  "hook-long-draft": () => setDraft(draftKey("composer", store.currentProject(), "lead"), LONG),
  // A claude lead with a long transcript, then one more message (the Conversation's scrolling).
  "hook-many": () => {
    setHarness("claude");
    backend.transcripts.lead = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, kind: "assistant" as const, text: `note-${String(i).padStart(3, "0")}` }));
  },
  "hook-more": () => {
    const n = backend.transcripts.lead?.length ?? 0;
    backend.appendTranscript("lead", { id: `m${n}`, kind: "assistant", text: `note-${String(n).padStart(3, "0")}` });
  },
  // send-scroll: the lead is busy (Enter queues: "sends when free"), or waits on a permission card.
  "hook-busy": () => backend.setAgentState("lead", "working"),
  "hook-idle": () => backend.setAgentState("lead", "idle"),
  "hook-pending": () => backend.setAgentState("lead", "needs_input", { text: "Bash: cargo test", answer_keys: ["1", "2", "3"], kind: "permission", tool: "Bash" } as never),
  "hook-deliver": () => backend.deliverNext("lead"),
  // The agent answers (a long reply: the content grows by more than a screen at once).
  "hook-reply": () => {
    const n = backend.transcripts.lead?.length ?? 0;
    backend.appendTranscript("lead", { id: `r${n}`, kind: "assistant", text: `reply-${n}\n\n${"A longer paragraph of the reply.\n\n".repeat(12)}` });
  },
  // The lead's pane is not listed (gone from pane_list, or in another candi session).
  "hook-no-pane": () => {
    backend.data.panes = backend.data.panes.filter((p) => p.agent?.name !== "lead");
    Object.assign(lead(), { pane: null });
  },
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1">
        <Shell store={store} />
        <View class="absolute bottom-0 left-0 flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-1 w-1" />}
          </Each>
        </View>
        <Text testID="hook-none" class="absolute bottom-0 right-0 opacity-0 text-foreground">-</Text>
      </View>
    )}
  </Window>
));

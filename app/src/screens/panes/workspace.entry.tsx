// Test entry: the v4 agent workspace (AgentScreen on desktop) over
// MockBackend.v4() with a recording shell (workspace.test.tsx). The pick-*
// buttons switch the agent shown; the hooks drive the mock host.
import { mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { itemKey, type LayoutClass, type NavItem } from "../types";
import type { PaneHostApi } from "./index";
import { AgentScreen } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 1, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = MockBackend.v4();
const store = setStore(backend, {
  ...FAST,
  // The app's 1 Hz scrollback poll (perf C3), not the fast tick's.
  model: { quietMs: 30, tickMs: 50, recheckMs: 100, workingWindowMs: 300, scrollbackPollMs: 1000, notify: () => {}, setBadge: () => {} },
});
void store.connect("devbox", "app");

const opened = signal<string[]>([]);
const rec = (s: string) => opened.set([...opened(), s]);
const width = () => windowSize().width;
const shell: PaneHostApi = {
  open: (item: NavItem, mode?: string) => rec(`${itemKey(item)}${mode ? `@${mode}` : ""}`),
  back: () => {},
  layout: (): LayoutClass => (width() < 640 ? "mobile" : width() < 1024 ? "tablet" : "desktop"),
  inspect: (item) => rec(`inspect:${item?.kind ?? ""}`),
  openPalette: () => {},
  openTask: (id, o) => rec(`task:${id}:${o?.tab ?? ""}:${o?.file ?? ""}`),
};

const calls = signal("");
const METHODS = ["paneKeys", "paneSend", "agentPrompt", "agentRestart", "gateLog", "diff"];
setInterval(() => {
  const s = METHODS.flatMap((m) => backend.callsOf(m).map((c) => `${m}${JSON.stringify(c)}`)).join("\n");
  if (s !== calls()) calls.set(s);
}, 30);
/** Pane feeds and scrollback reads (not the needs-input detector's screen reads): perf C3. */
const reads = signal("");
setInterval(() => {
  const s = [
    ...backend.callsOf("paneStream").map((c) => `paneStream${JSON.stringify(c)}`),
    ...backend.callsOf("paneRead").filter((c) => c[2] !== true).map((c) => `paneRead${JSON.stringify(c)}`),
  ].join("\n");
  if (s !== reads()) reads.set(s);
}, 30);

const agent = signal("worker-1");
const hooks: Record<string, () => void> = {
  "pick-worker-1": () => agent.set("worker-1"),
  "pick-worker-3": () => agent.set("worker-3"),
  "pick-worker-4": () => agent.set("worker-4"),
  "pick-lead": () => agent.set("lead"),
  "pick-worker-5": () => agent.set("worker-5"),
  "pick-worker-6": () => agent.set("worker-6"),
  "pick-worker-7": () => agent.set("worker-7"),
  // Claim / finish times and commits, as task_ledger gives them (rail.test.tsx).
  "hook-ledger": () => {
    const at = (h: number, m: number) => Math.floor(new Date(new Date().setHours(h, m, 0, 0)).getTime() / 1000);
    store.taskLedger.set({
      ...store.taskLedger(),
      "login-form": { task: "login-form", claimed_at: at(0, 42), claimed_by: "a2" },
      "api-auth": { task: "api-auth", claimed_at: at(0, 10), done_at: at(0, 58) },
      theme: { task: "theme", claimed_at: at(0, 5), done_at: at(0, 30), commit: "a41c9e2" },
    });
  },
  "hook-dep-done": () => backend.setTaskStatus("api-routes", "done"),
  // A cwd on every pane (the v4 fixtures have none).
  "hook-cwd": () => {
    for (const p of (backend as unknown as { data: { panes: { cwd?: string | null }[] } }).data.panes) p.cwd = "/home/me/code/app";
    store.panes.set(store.panes().map((p) => ({ ...p, cwd: "/home/me/code/app" })));
  },
  // A done task assigned by agent id (a1 = lead): the lead stays task-less, the task is recent.
  "hook-lead-done": () => {
    const t = (backend as unknown as { data: { board: { tasks: { id: string; assignee?: string | null }[] } } }).data.board.tasks.find((x) => x.id === "theme");
    if (t) t.assignee = "a1";
    backend.setTaskStatus("theme", "done");
  },
  // A pane whose output the parser cannot structure.
  "hook-link": () =>
    backend.setPaneText("w1:p1", '❯ [Link: 1 message(s) received]\n\n  From "jonggrang":\n  worker-1 left\n\n● Nothing needs doing.\n\n✻ Worked for 1s · done 12:00 PM\n'),
  "hook-raw": () => backend.setPaneText("w1:p1", "plain output line one\nplain output line two\n"),
  "hook-lease-request": () =>
    store.setLeaseRequests([{ id: "r1", from: "worker-3", glob: "src/login/**", task: "login-form", reason: "needs the error type", at: Date.now() }]),
  "hook-fail-prompt": () => (backend.failures.agentPrompt = "worker-3 is not running"),
  "hook-readonly": () => backend.setConn({ mode: "read-only" }),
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
          <Text testID="reads" class="text-foreground text-[8px]">{reads()}</Text>
        </View>
        <Each of={[agent()]}>
          {(name) => <AgentScreen store={store} shell={shell} item={{ kind: "agent", name: name(), project: "app", machine: "devbox" }} />}
        </Each>
      </View>
    )}
  </Window>
));

// Test entry: the shell over the offline mock store (shell.test.tsx).
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../store";
import { Shell, shellEntered } from "./Shell";
import { openHostTab } from "./HostLayout";
import type { Nav } from "./nav";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const backend = new MockBackend();
const store = setStore(backend, FAST);
/** The shell's desktop nav (Shell's onNav), for hooks that reach what has no button. */
let nav: Nav | null = null;

// Test hooks: the test drives the mock host through these (tiny, bottom-left).
const hooks: Record<string, () => void> = {
  // Connect and enter the app (as First run's Open app does on desktop).
  "hook-connect": () => {
    shellEntered.set(true);
    void store.connect("devbox").catch(() => {});
  },
  // Connect only: the desktop stays on First run until a project is entered.
  "hook-connect-only": () => void store.connect("devbox").catch(() => {}),
  "hook-disconnect": () => store.disconnect(),
  // The open project's team_status starts failing (three reads: the stale banner), then answers again.
  "hook-team-fail": () => {
    backend.failures.teamStatus = "internal: team_status failed: db locked";
    void (async () => {
      for (let i = 0; i < 3; i++) await store.refreshTeam().catch(() => {});
    })();
  },
  "hook-team-ok": () => {
    delete backend.failures.teamStatus;
  },
  // Opens host tab w1:t1 as a host split (the v4 shell has no host tab chips; nav.openHost).
  "hook-open-host": () => {
    const t = store.tabs().find((x) => x.id === "w1:t1");
    if (t && nav) openHostTab(store, nav, t);
  },
  // A second machine and a second project with one agent pane (press before hook-connect).
  "hook-second-space": () => {
    backend.data.machines.push({ name: "mac-mini", id: "4e1a9c7d2b03", ticket: "jgt1x", mode: "control", added: 1767052800, transport: "lite", store: "app", lite_fallback: [] });
    backend.data.projects.projects.push({ name: "api", path: "/home/me/code/api", running: true, workspace: "w3", session: "main" });
    backend.data.panes.push({ id: "w3:p1", workspace: "w3", tab: "w3:t1", title: "api-worker", focused: false, kind: "agent", project: "api", agent: { name: "api-worker", role: "worker", status: "working", project: "api" } });
    void store.refreshMachines();
  },
  "hook-block-w1": () => backend.emit({ type: "agent_status", pane: "w1:p2", status: "blocked" }),
  // worker-2 starts a turn: a later done is a real finish (BB-10 toasts only those).
  "hook-work-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "working" }),
  "hook-done-w2": () => backend.emit({ type: "agent_status", pane: "w1:p3", status: "done" }),
  // Read-only device mode (host layout edits disabled).
  "hook-readonly": () => backend.setConn({ mode: "read-only" }),
  // A 0.47 host: none of the layout tools (press before hook-connect).
  "hook-old-host": () => {
    backend.tools = backend.tools.filter((t) => !["layout_get", "split_resize", "tab_rename", "tab_move"].includes(t));
  },
  // Toggle candi's zoom of worker-1's pane in the team tab.
  "hook-zoom": () => {
    const l = backend.layouts["w1:t1"];
    if (!l) return;
    l.zoomed = l.zoomed ? null : "w1:p2";
    backend.emit({ type: "layout", tab: "w1:t1", workspace: "w1", raw: { kind: "layout.changed" } });
  },
  // A second host tab in w1 (to reorder), as tab.created would bring it.
  "hook-add-tab": () => {
    backend.data.tabs.push({ id: "w1:t2", workspace: "w1", label: "logs", focused: false, panes: 0 });
    backend.emit({ type: "tab", action: "created", tab: "w1:t2", workspace: "w1" });
  },
  // A failed host action, as the store's act() records it (the same text twice dedupes).
  "hook-fail": () => store.lastError.set("[refused] pane_send: denied by policy"),
  "hook-fail-2": () => store.lastError.set("not_found: no pane w9:p9"),
  // Shows whether store.lastError is set (test-only text).
  "hook-error-state": () => calls.set(store.lastError() ?? "none"),
  // Copies the layout calls made so far into hook-calls (test-only text).
  "hook-dump": () =>
    calls.set(
      backend.calls
        .filter(([n]) => ["splitResize", "tabRename", "tabMove"].includes(n))
        .map(([n, a]) => `${n}(${JSON.stringify(a)})`)
        .join(" "),
    ),
};
const calls = signal("");

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1">
        <Shell store={store} onNav={(n) => (nav = n)} />
        <View class="absolute bottom-0 left-0 flex-row">
          <Each of={Object.keys(hooks)}>
            {(k) => <View testID={k()} role="button" onPress={() => hooks[k()]()} class="h-1 w-1" />}
          </Each>
        </View>
        <Text testID="hook-calls" class="absolute bottom-0 right-0 opacity-0">{calls() || "-"}</Text>
      </View>
    )}
  </Window>
));

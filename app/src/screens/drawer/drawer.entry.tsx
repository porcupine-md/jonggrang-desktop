// Test entry: the task drawer over the v4 mock host (drawer.test.tsx). A plain
// board stand-in underneath with buttons that open the drawer, a stub shell that
// records what the drawer opens, and the v4 fixture plus a diff for `api-auth`.
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore, v4Data } from "../../store";
import { itemKey, type NavItem, type ShellApi } from "../types";
import { openTaskDrawer, TaskDrawerHost } from "./index";

const AUTH_DIFF = [
  "diff --git a/src/api/auth.rs b/src/api/auth.rs",
  "index 1111111..2222222 100644",
  "--- a/src/api/auth.rs",
  "+++ b/src/api/auth.rs",
  "@@ -40,4 +40,5 @@ pub struct Bucket {",
  " const BURST: f64 = 20.0;",
  "-const REFILL_PER_SEC: f64 = 2.0;",
  "+const REFILL_PER_SEC: f64 = 1.0;",
  "+const IDLE_SWEEP: u64 = 600;",
  " ",
  " impl Bucket {",
  "diff --git a/src/api/lib.rs b/src/api/lib.rs",
  "--- a/src/api/lib.rs",
  "+++ b/src/api/lib.rs",
  "@@ -1,2 +1,3 @@",
  " mod auth;",
  "+mod limit;",
  " mod routes;",
  "diff --git a/.jonggrang/memory/nodes/01ABC.md b/.jonggrang/memory/nodes/01ABC.md",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/.jonggrang/memory/nodes/01ABC.md",
  "@@ -0,0 +1 @@",
  "+Bucket refill is per second.",
  "",
].join("\n");

class DrawerMock extends MockBackend {
  // 0.53: api-auth's gate ran in another checkout: the host answers from the ledger (path null).
  gateLog(task: string, maxBytes?: number) {
    if (task !== "api-auth") return super.gateLog(task, maxBytes);
    this.calls.push(["gateLog", [task, maxBytes]]);
    return Promise.resolve({ task, source: "ledger", path: null, bytes: 90000, truncated: true, passed: false, run: "isolated", exit: "exit code 101", at: 1798786100, text: "test limit::refill ... ok\ntest limit::burst ... FAILED\n" });
  }
  diff(task?: string, maxBytes?: number) {
    this.calls.push(["diff", [task, maxBytes]]);
    return Promise.resolve(task === "api-auth" ? AUTH_DIFF : "");
  }
}

const data = v4Data();
data.tasks["api-auth"] = { ...data.tasks["api-auth"], accept: "cd app && cargo test", paths: ["src/api/**"], deps: ["login-form"] };
const mock = new DrawerMock(data);
const store = setStore(mock, { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 });
void store.connect("devbox", "app");

const opened = signal<string[]>([]);
const shell: ShellApi = {
  open: (item: NavItem) => opened.set([...opened(), itemKey(item)]),
  back: () => undefined,
  layout: () => "desktop",
  inspect: () => undefined,
  openPalette: () => undefined,
};

const calls = signal("");
const refreshCalls = (): void => calls.set(mock.calls.filter(([m]) => m === "reviewApprove" || m === "reviewReject" || m === "agentPrompt" || m === "taskRetry").map(([m, a]) => `${m}(${JSON.stringify(a)})`).join("\n"));
setInterval(refreshCalls, 20);

mount(() => (
  <Window id="main">
    {() => (
      <View class="relative flex-1 flex-col bg-background">
        <View class="flex-row gap-2 p-2">
          <View testID="open-review" onPress={() => openTaskDrawer("api-auth", { tab: "changes" })}>
            <Text class="text-foreground">review</Text>
          </View>
          <View testID="open-failed" onPress={() => openTaskDrawer("billing", { tab: "gate" })}>
            <Text class="text-foreground">failed</Text>
          </View>
          <View testID="open-ledger" onPress={() => openTaskDrawer("api-auth", { tab: "gate" })}>
            <Text class="text-foreground">ledger gate</Text>
          </View>
          <View testID="open-running" onPress={() => openTaskDrawer("login-form")}>
            <Text class="text-foreground">running</Text>
          </View>
        </View>
        <Text testID="opened" class="text-foreground">{opened().join(",")}</Text>
        <Text testID="calls" class="text-foreground">{calls()}</Text>
        <TaskDrawerHost store={store} shell={shell} />
      </View>
    )}
  </Window>
));

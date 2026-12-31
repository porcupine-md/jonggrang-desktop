// Test entry (files.test.tsx): the Files and Memory screens over a connected
// mock store (full mode) with a richer diff / files / memory / report, and a
// stub shell. Buttons switch the mode (control / read-only) and act like a
// host before 0.48 (no files_list / grep / git tools).
import { mount, signal, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, MOCK_TOOLS, setStore } from "../../store";
import { Button } from "../../ui";
import type { LayoutClass, NavItem, ShellApi } from "../types";
import { FilesScreen } from "./FilesView";
import { MemoryScreen } from "./MemoryView";
import { WORKING_DIFF } from "./fixtures";

const FILES: Record<string, string> = {
  "src/login/Form.tsx": 'import { signal } from "nsh";\nconst email = signal("");\nexport function Form() {}\n',
  "README.md": "# Hello\n\nThe app.\n",
};

const MEMORY = [
  { id: "m1", kind: "gotcha", title: "Login needs a token", body: "Call auth first.", about: ["src/login/**"], links: ["m2"], by: { task: "login-form", agent: "a2" }, created: "2026-12-30T10:00:00Z" },
  { id: "m2", kind: "decision", title: "Use signals for forms", body: "No stores per form.", about: ["src/**"], links: [], by: { task: "api-auth", agent: "a3" } },
];

class FilesMock extends MockBackend {
  override diff(task?: string, maxBytes?: number) {
    void maxBytes;
    if (task === "api-auth") return Promise.resolve("diff --git a/src/api/auth.rs b/src/api/auth.rs\n--- a/src/api/auth.rs\n+++ b/src/api/auth.rs\n@@ -1 +1 @@\n-old\n+new\n");
    return Promise.resolve(task ? "" : WORKING_DIFF);
  }
  override filesRead(path: string) {
    const f = FILES[path];
    return f !== undefined ? Promise.resolve(f) : Promise.reject(new Error(`${path}: no such file`));
  }
  override memorySearch(query?: string, path?: string) {
    const q = (query ?? "").toLowerCase();
    return Promise.resolve(MEMORY.filter((n) => (!q || n.title.toLowerCase().includes(q)) && (!path || n.about.some((a) => a.startsWith(path.replace(/\*.*$/, ""))))) as unknown);
  }
  override memoryGet(id: string) {
    const n = MEMORY.find((m) => m.id === id);
    return n ? Promise.resolve(n as unknown) : Promise.reject(new Error(`no node ${id}`));
  }
  /** Slow, so the test sees the pending (host confirm) state. */
  override gitCommit(message: string) {
    return new Promise<void>((r) => setTimeout(r, 400)).then(() => super.gitCommit(message));
  }
  override report() {
    return Promise.resolve({ tasks: [{ id: "api-auth", title: "Auth API", agent: "worker-2", commit: "abcdef1234", touched: ["src/api/auth.rs"] }] } as unknown);
  }
}

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const mock = new FilesMock();
// Two leases: the login files belong to login-form (worker-1); src/ui/** to a
// ui-field task held by worker-2; NOTES.txt stays unleased.
mock.data.board.leases = [
  { glob: "src/login/**", holder: "worker-1", task: "login-form" },
  { glob: "src/ui/**", holder: "worker-2", task: "ui-field" },
];
mock.data.board.tasks.push({ id: "ui-field", title: "Field component", status: "running", assignee: "worker-2" });
const store = setStore(mock, FAST);
void store.connect("devbox", "app");
const OLD_TOOLS = ["files_list", "grep", "git_status", "git_log", "git_branches", "git_diff", "git_stage", "git_unstage", "git_commit", "git_branch_switch"];
const layout = (): LayoutClass => (windowSize().width < 640 ? "mobile" : windowSize().width < 1024 ? "tablet" : "desktop");
const opened = signal<string[]>([]);
const shell: ShellApi = {
  open: (item: NavItem) => opened.set([...opened(), JSON.stringify(item)]),
  back: () => {},
  layout,
  inspect: () => {},
  openPalette: () => {},
};
const which = signal<"files" | "memory" | "none">("files");
const remount = () => {
  which.set("none");
  setTimeout(() => which.set("files"), 20);
};

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col">
        <View class="flex-row gap-2">
          <Button testID="entry-files" label="Files" size="sm" onPress={() => which.set("files")} />
          <Button testID="entry-memory" label="Memory" size="sm" onPress={() => which.set("memory")} />
          <Button testID="entry-control" label="Control" size="sm" onPress={() => mock.setConn({ mode: "control" })} />
          <Button testID="entry-readonly" label="Read-only" size="sm" onPress={() => mock.setConn({ mode: "read-only" })} />
          <Button
            testID="entry-oldhost"
            label="Old host"
            size="sm"
            onPress={() => {
              mock.tools = MOCK_TOOLS.filter((t) => !OLD_TOOLS.includes(t));
              void store.refreshHost().then(remount);
            }}
          />
        </View>
        <If when={which() === "files"}>
          <FilesScreen store={store} shell={shell} item={{ kind: "view", view: "files", project: "app" }} />
        </If>
        <If when={which() === "memory"}>
          <MemoryScreen store={store} shell={shell} item={{ kind: "view", view: "memory", project: "app" }} />
        </If>
      </View>
    )}
  </Window>
));

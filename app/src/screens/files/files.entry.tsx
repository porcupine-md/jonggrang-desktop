// Test entry (files.test.tsx): the Files and Memory screens over a mock store
// with a richer diff / files / memory / report, and a stub shell.
import { mount, signal, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { createStore, MockBackend } from "../../store";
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
  override report() {
    return Promise.resolve({ tasks: [{ id: "api-auth", title: "Auth API", agent: "worker-2", commit: "abcdef1234", touched: ["src/api/auth.rs"] }] } as unknown);
  }
}

const store = createStore(new FilesMock());
const layout = (): LayoutClass => (windowSize().width < 640 ? "mobile" : windowSize().width < 1024 ? "tablet" : "desktop");
const opened = signal<string[]>([]);
const shell: ShellApi = {
  open: (item: NavItem) => opened.set([...opened(), JSON.stringify(item)]),
  back: () => {},
  layout,
  inspect: () => {},
  openPalette: () => {},
};
const which = signal<"files" | "memory">("files");

mount(() => (
  <Window id="main">
    {() => (
      <View class="flex-1 flex-col">
        <View class="flex-row gap-2">
          <Button testID="entry-files" label="Files" size="sm" onPress={() => which.set("files")} />
          <Button testID="entry-memory" label="Memory" size="sm" onPress={() => which.set("memory")} />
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

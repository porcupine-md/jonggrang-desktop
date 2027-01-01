// Test entry: <Overlays> over the offline mock store with a recording shell
// (overlays.test.tsx). The menu below stands in for the shell's buildMenu(); the
// keymap is the shell's real one (the §4 table). v4 data: worker-7's api-auth
// waits on the user's product lane, so "Approve api-auth" shows.
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { Window } from "nsh/desktop";
import { MockBackend, setStore, v4Data } from "../../store";
import { keymap } from "../../shell/menu";
import { Button } from "../../ui";
import { itemKey, type NavItem, type ShellApi } from "../types";
import { createOverlayController, ItemContextMenu, Overlays, shellName } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const mock = new MockBackend(v4Data());
const store = setStore(mock, FAST);
void store.connect("devbox", "app").catch(() => {});
const calls = signal("");
const RECORDED = ["reviewApprove", "paneSplit", "tabCreate", "paneClose", "agentInterrupt", "paneKeys"];
setInterval(() => calls.set(mock.calls.filter(([m]) => RECORDED.includes(m)).map(([m, a]) => `${m}(${JSON.stringify(a)})`).join("\n")), 20);

const log = signal<string[]>([]);
const record = (s: string) => log.set([...log(), s]);
const shell: ShellApi = {
  open: (item: NavItem, mode?: string) => record(`open ${itemKey(item)} ${mode ?? "preview"}`),
  back: () => record("back"),
  layout: computed(() => (windowSize().width < 640 ? "mobile" : windowSize().width < 1024 ? "tablet" : "desktop")),
  inspect: (item) => record(`inspect ${item ? itemKey(item) : "none"}`),
  openPalette: () => controller.openPalette(),
};
const controller = createOverlayController();

const menu = (): MenuItem[] => [
  {
    label: "View",
    submenu: [
      { label: "Toggle Sidebar", shortcut: "ctrl+shift+b", onSelect: () => record("menu sidebar") },
      { type: "separator" },
      { label: "Board", shortcut: "mod+shift+3", onSelect: () => record("menu board") },
      { label: "Split Right", shortcut: "ctrl+shift+d", disabled: true, onSelect: () => record("menu split") },
    ],
  },
  {
    label: "Go",
    submenu: [
      { label: "Go to Anything…", shortcut: "mod+k", onSelect: () => controller.openPalette() },
      { label: "Machines", submenu: [{ label: "devbox", onSelect: () => record("menu machine devbox") }] },
    ],
  },
  { label: "Edit", submenu: [{ role: "copy" }, { role: "paste" }] },
  { label: "Help", submenu: [{ label: "Keyboard Shortcuts", shortcut: "ctrl+shift+/", onSelect: () => controller.openShortcuts() }] },
];

const worker1: NavItem = { kind: "agent", name: "worker-1", pane: "w1:p2", project: "app", machine: "devbox" };
/** The newest plain shell pane (New shell adds one): its row has the shell context menu. */
const shellItem = (): (NavItem & { kind: "agent" }) | null => {
  const p = store.panes().filter((x) => x.kind === "shell").at(-1);
  return p ? { kind: "agent", name: shellName(store, p.id), pane: p.id, project: "app", machine: "devbox" } : null;
};

mount(() => (
  <Window id="main">
    {() => (
      <View testID="root" class="flex-1 flex-col gap-2 bg-background p-4">
        <View class="flex-row gap-2">
          <Button testID="btn-palette" label="Palette" onPress={() => controller.openPalette()} />
          <Button testID="btn-commands" label="Commands" onPress={() => controller.openPalette(">")} />
          <Button testID="btn-agent" label="Go to Agent" onPress={() => controller.openGoToAgent()} />
          <Button testID="btn-sessions" label="Sessions" onPress={() => controller.openSessions()} />
          <Button testID="btn-split-picker" label="Split with" onPress={() => controller.openSplitPicker("worker-1")} />
          <Button testID="btn-shortcuts" label="Shortcuts" onPress={() => controller.openShortcuts()} />
          <Button
            testID="btn-refuse-close"
            label="Refuse pane_close"
            onPress={() => {
              if (mock.failures.paneClose) delete mock.failures.paneClose;
              else mock.failures.paneClose = "[confirm_nobody] pane_close denied: nobody attached to confirm (no candi client is attached to the operator's session)";
            }}
          />
          <Button
            testID="btn-more-projects"
            label="More projects"
            onPress={() => {
              // One named KOKO, one whose path is under ~/KOKO ("Switch to" ranks the name first).
              mock.data.projects.projects.push(
                { name: "notes", path: "/home/me/KOKO/notes", running: false, workspace: null, session: "main" } as never,
                { name: "KOKO", path: "/home/me/work/koko", running: false, workspace: null, session: "main" } as never,
              );
              store.applyEvents([{ type: "workspace", action: "created", workspace: "w9" } as never]);
            }}
          />
          <Button
            testID="btn-foreign-pane"
            label="Other project's panes"
            onPress={() => {
              // Another project's viewer panes in another session (as tarsius new-test on a real host).
              for (const [id, title] of [["other/w9:p1", "files"], ["other/w9:p2", "git"]]) {
                mock.data.panes.push({ id, session: "other", qualified_id: id, workspace: "w9", tab: "w9:t1", title, cwd: "/home/me/other/new-test", focused: false, kind: "shell", project: "/home/me/other/new-test" });
              }
              store.applyEvents([{ type: "pane", action: "created", pane: "other/w9:p2" } as never]);
            }}
          />
        </View>
        <ItemContextMenu testID="row-menu" store={store} shell={shell} item={worker1}>
          <View testID="row-worker-1" class="h-8 justify-center px-2">
            <Text class="text-foreground">worker-1</Text>
          </View>
        </ItemContextMenu>
        <If when={shellItem()}>
          <ItemContextMenu testID="shell-menu" store={store} shell={shell} item={shellItem()!}>
            <View testID="row-shell" class="h-8 justify-center px-2">
              <Text class="text-foreground">{shellItem()!.name}</Text>
            </View>
          </ItemContextMenu>
        </If>
        <Text testID="agents" class="text-foreground">{store.agents().map((a) => a.name).join(",")}</Text>
        <Text testID="log" class="text-foreground">{log().join("\n")}</Text>
        <Text testID="calls" class="text-foreground">{calls()}</Text>
        <Text testID="current-project" class="text-foreground">{store.currentProject() ?? ""}</Text>
        <Overlays
          store={store}
          shell={shell}
          controller={controller}
          menu={menu}
          keymap={keymap}
          commands={() => [{ id: "inspector", label: "Toggle Inspector", shortcut: "ctrl+alt+i", run: () => record("cmd inspector") }]}
        />
      </View>
    )}
  </Window>
));

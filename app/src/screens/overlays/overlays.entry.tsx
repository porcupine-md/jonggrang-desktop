// Test entry: <Overlays> over the offline mock store with a recording shell
// (overlays.test.tsx). The menu below stands in for the shell's buildMenu().
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { Window } from "nsh/desktop";
import { MockBackend, setStore } from "../../store";
import { Button } from "../../ui";
import { itemKey, type NavItem, type ShellApi } from "../types";
import { createOverlayController, ItemContextMenu, Overlays } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const store = setStore(new MockBackend(), FAST);
void store.connect("devbox").catch(() => {});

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

mount(() => (
  <Window id="main">
    {() => (
      <View testID="root" class="flex-1 flex-col gap-2 bg-background p-4">
        <View class="flex-row gap-2">
          <Button testID="btn-palette" label="Palette" onPress={() => controller.openPalette()} />
          <Button testID="btn-commands" label="Commands" onPress={() => controller.openPalette(">")} />
          <Button testID="btn-agent" label="Go to Agent" onPress={() => controller.openGoToAgent()} />
          <Button testID="btn-sessions" label="Sessions" onPress={() => controller.openSessions()} />
          <Button testID="btn-shortcuts" label="Shortcuts" onPress={() => controller.openShortcuts()} />
        </View>
        <ItemContextMenu testID="row-menu" store={store} shell={shell} item={worker1}>
          <View testID="row-worker-1" class="h-8 justify-center px-2">
            <Text class="text-foreground">worker-1</Text>
          </View>
        </ItemContextMenu>
        <Text testID="agents" class="text-foreground">{store.agents().map((a) => a.name).join(",")}</Text>
        <Text testID="log" class="text-foreground">{log().join("\n")}</Text>
        <Overlays
          store={store}
          shell={shell}
          controller={controller}
          menu={menu}
          commands={() => [{ id: "inspector", label: "Toggle Inspector", shortcut: "ctrl+alt+i", run: () => record("cmd inspector") }]}
        />
      </View>
    )}
  </Window>
));

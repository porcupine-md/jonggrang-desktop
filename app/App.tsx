import { mount, signal, Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { Window } from "nsh/desktop";
import { Core } from "jonggrang-native";
// Imported for its side effect: registers the "JetBrains Mono" family the
// theme's font-sans / font-mono name (an unused import would be elided).
import "./assets/fonts/JetBrainsMono-Regular.ttf";
import "./assets/fonts/JetBrainsMono-Medium.ttf";
import "./assets/fonts/JetBrainsMono-Bold.ttf";

type Section = "inbox" | "board" | "files" | "machines";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "board", label: "Board" },
  { id: "files", label: "Files" },
  { id: "machines", label: "Machines" },
];

const label = (id: Section) => SECTIONS.find((s) => s.id === id)!.label;

function App() {
  const section = signal<Section>("inbox");
  // Async Rust call (a Promise): proves the bridge off the UI thread.
  const greeting = signal("");
  Core.hello("jonggrang").then((g) => greeting.set(g));

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row">
        {/* Sidebar: md and wider. */}
        <View testID="sidebar" class="hidden md:flex w-56 flex-col gap-1 border-r border-sidebar-border bg-sidebar p-3">
          <Text class="px-2 pb-3 font-mono text-base font-bold text-sidebar-foreground">Jonggrang</Text>
          <Tabs orientation="vertical" class="flex-col gap-1" accessibilityLabel="Sections">
            <Each of={SECTIONS}>
              {(s) => (
                <Tab
                  testID={`side-${s().id}`}
                  selected={section() === s().id}
                  onPress={() => section.set(s().id)}
                  class="group rounded-(--radius) px-3 py-2 hover:bg-sidebar-accent selected:bg-sidebar-accent"
                >
                  <Text class="text-sm text-muted-foreground group-selected:text-sidebar-accent-foreground">{s().label}</Text>
                </Tab>
              )}
            </Each>
          </Tabs>
          <View class="flex-1" />
          <Text class="px-2 text-xs text-muted-foreground">{`core ${Core.version()}`}</Text>
        </View>

        <View class="flex-1 flex-col">
          {/* Top tab bar: md and wider (open views of the section). */}
          <View testID="topbar" class="hidden md:flex h-11 flex-row items-center border-b border-border bg-card px-3">
            <Tabs class="flex-row gap-4" indicatorClass="bottom-0 h-0.5 bg-primary" accessibilityLabel="Open views">
              <Tab selected class="group h-11 justify-center px-1">
                <Text class="text-sm text-foreground">{label(section())}</Text>
              </Tab>
            </Tabs>
          </View>

          {/* Content. */}
          <View testID="content" class="flex-1 items-center justify-center gap-3 p-6">
            <Text class="text-2xl font-bold text-foreground">{label(section())}</Text>
            <Text testID="greeting" class="font-mono text-sm text-muted-foreground">{greeting()}</Text>
            <View class="flex-row gap-3">
              <Status name="working" class="bg-working" />
              <Status name="blocked" class="bg-blocked" />
              <Status name="done" class="bg-done" />
              <Status name="idle" class="bg-idle" />
            </View>
          </View>
        </View>
      </View>

      {/* Bottom tab bar: below md. */}
      <View testID="bottombar" class="flex md:hidden border-t border-border bg-card" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <Tabs class="flex-row" accessibilityLabel="Sections">
          <Each of={SECTIONS}>
            {(s) => (
              <Tab
                testID={`bottom-${s().id}`}
                selected={section() === s().id}
                onPress={() => section.set(s().id)}
                class="group flex-1 items-center py-3"
              >
                <Text class="text-xs text-muted-foreground group-selected:text-primary">{s().label}</Text>
              </Tab>
            )}
          </Each>
        </Tabs>
      </View>
    </View>
  );
}

function Status(props: { name: string; class: string }) {
  return (
    <View class="flex-row items-center gap-1">
      <View class={`h-2 w-2 rounded-full ${props.class}`} />
      <Text class="text-xs text-muted-foreground">{props.name}</Text>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);

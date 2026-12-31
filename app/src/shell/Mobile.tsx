// Mobile (< 640pt, docs/design/README.md §6): bottom tabs Inbox / Board /
// Files / Machines, each with its own NavStack. Detail opens as a pushed page.
import { signal, Text, View } from "nsh";
import { createNavStack, NavPage, NavStack, Tab as BaseTab, Tabs, type NavStackState } from "nsh/base";
import type { Store } from "../store";
import { itemLabel, VIEW_GLYPHS, type NavItem, type ShellApi, type ViewId } from "../screens";
import { Badge, IconButton, TEXT_SIZE } from "../ui";
import { counts } from "./status";
import { ScreenHost } from "./ScreenHost";
import { toastCounts } from "./Toasts";

export type MobileTab = "inbox" | "board" | "files" | "machines";
export const MOBILE_TABS: { id: MobileTab; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "board", label: "Board" },
  { id: "files", label: "Files" },
  { id: "machines", label: "Machines" },
];

/** Where an item lands on the phone: a tab root, or pushed on the current tab. */
const TAB_OF: Partial<Record<ViewId, MobileTab>> = { inbox: "inbox", activity: "inbox", board: "board", files: "files", memory: "files", machines: "machines" };

export interface MobileNav {
  tab: () => MobileTab;
  selectTab(id: MobileTab): void;
  open(item: NavItem): void;
  back(): void;
  stacks: Record<MobileTab, NavStackState<NavItem>>;
}

export function createMobileNav(initial: MobileTab): MobileNav {
  const tab = signal<MobileTab>(initial);
  const stacks = Object.fromEntries(
    MOBILE_TABS.map((t) => [t.id, createNavStack<NavItem>([{ kind: "view", view: t.id }])]),
  ) as Record<MobileTab, NavStackState<NavItem>>;
  return {
    tab,
    stacks,
    selectTab(id) {
      // Tapping the selected tab again pops it to its root, as on iOS.
      if (tab() === id) stacks[id].popToRoot();
      tab.set(id);
    },
    open(item) {
      if (item.kind === "view" && TAB_OF[item.view]) {
        const id = TAB_OF[item.view]!;
        tab.set(id);
        if (item.view === id) stacks[id].popToRoot();
        else stacks[id].push(item);
        return;
      }
      stacks[tab()].push(item);
    },
    back() {
      stacks[tab()].pop();
    },
  };
}

export function MobileShell(props: { store: Store; shell: ShellApi; nav: MobileNav }) {
  const badge = (id: MobileTab) => (id === "inbox" ? counts(props.store).needs : id === "board" ? counts(props.store).approval : 0);
  return (
    <View testID="mobile" class="flex-1 flex-col bg-background">
      <View class="flex-1">
        <Each of={MOBILE_TABS}>
          {(t) => (
            <View testID={`stack-${t().id}`} class={props.nav.tab() === t().id ? "flex flex-1 flex-col" : "hidden"}>
              <NavStack state={props.nav.stacks[t().id]} class="flex-1">
                {(route, index) => (
                  <NavPage
                    testID={`page-${t().id}-${index()}`}
                    header={
                      <View class="h-11 flex-row items-center gap-2 border-b border-border bg-card px-2">
                        <If when={index() > 0}>
                          <IconButton testID="mobile-back" icon="‹" label="Back" size="lg" onPress={() => props.nav.stacks[t().id].pop()} />
                        </If>
                        <Text class={`flex-1 ${TEXT_SIZE.base} font-semibold text-foreground line-clamp-1 ${index() > 0 ? "" : "px-2"}`}>{itemLabel(route)}</Text>
                        <IconButton testID="mobile-search" icon="⌕" label="Go to anything" size="lg" onPress={props.shell.openPalette} />
                      </View>
                    }
                    class="flex-1"
                  >
                    <View testID="content" class="flex-1 flex-col">
                      <ScreenHost store={props.store} shell={props.shell} item={route} />
                    </View>
                  </NavPage>
                )}
              </NavStack>
            </View>
          )}
        </Each>
      </View>
      <View testID="bottombar" class="border-t border-border bg-card" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <Tabs class="flex-row" accessibilityLabel="Sections">
          <Each of={MOBILE_TABS}>
            {(t) => (
              <BaseTab
                testID={`bottom-${t().id}`}
                selected={props.nav.tab() === t().id}
                onPress={() => props.nav.selectTab(t().id)}
                accessibilityLabel={t().label}
                class="group flex-1 items-center gap-0.5 py-2"
              >
                <View class="flex-row items-center gap-1">
                  <Text class={`font-mono ${TEXT_SIZE.base} text-muted-foreground group-selected:text-primary`}>{VIEW_GLYPHS[t().id]}</Text>
                  <If when={badge(t().id) > 0}>
                    <Badge testID={`bottom-${t().id}-badge`} label={String(badge(t().id))} tone={t().id === "board" ? "review" : "error"} variant="solid" />
                  </If>
                  <If when={t().id === "inbox" && toastCounts(props.store).done > 0}>
                    <Badge testID="bottom-inbox-done" label={`✔${toastCounts(props.store).done}`} tone="ok" variant="solid" />
                  </If>
                </View>
                <Text class={`${TEXT_SIZE.xs} text-muted-foreground group-selected:text-primary`}>{t().label}</Text>
              </BaseTab>
            )}
          </Each>
        </Tabs>
      </View>
    </View>
  );
}

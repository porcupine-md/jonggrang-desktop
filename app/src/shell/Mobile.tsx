// Mobile (< 640pt, design/previews/v3/mobile-01): a floating pill tab bar with
// Inbox (badge) and Machines, each with its own NavStack; Board and Files are
// reached from a project and open as pushed pages. Settings is a round button
// at the top right of a tab's root page.
import { effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, createNavStack, NavPage, NavStack, Tab as BaseTab, Tabs, type NavStackState } from "nsh/base";
import type { Store } from "../store";
import { itemLabel, type NavItem, type ShellApi, type ViewId } from "../screens";
import { CardSheet, IconButton, Label, Pill, RoundButton, TEXT_SIZE, V3_RADIUS } from "../ui";
import { ThemeSetting } from "../settings";
import { counts } from "./status";
import { ScreenHost } from "./ScreenHost";
import { toastCounts } from "./Toasts";
import { paneItem, slug, tabPanes } from "./HostLayout";

/**
 * Phone: one pane at a time, with the other panes of its host tab listed in
 * the host's tree order (layout_get; tab_list order on a 0.47 host). A tap
 * swaps the page for that pane.
 */
export function MobilePanes(props: { store: Store; route: NavItem; onPick: (item: NavItem) => void }) {
  const pane = () => (props.route.kind === "agent" ? props.route.pane ?? null : null);
  const tab = () => {
    const id = pane();
    return id ? props.store.panes().find((p) => p.id === id)?.tab ?? null : null;
  };
  effect(() => {
    const t = tab();
    if (t && !untracked(() => props.store.layouts()[t])) void props.store.loadLayout(t);
  });
  const ids = () => (tab() ? tabPanes(props.store, tab()!) : []);
  const label = (id: string) => {
    const it = paneItem(props.store, props.store.panes().find((p) => p.id === id), id);
    return it.kind === "agent" ? it.name : id;
  };
  return (
    <If when={ids().length > 1}>
      <Scroll horizontal testID="mobile-panes" class="max-h-10 border-b border-border bg-card">
        <View class="flex-row items-center gap-1 px-2 py-1.5">
          <Each of={ids()}>
            {(id) => (
              <BaseButton
                testID={`mobile-pane-${slug(id())}`}
                accessibilityLabel={label(id())}
                accessibilityState={{ selected: id() === pane() }}
                onPress={() => id() !== pane() && props.onPick(paneItem(props.store, props.store.panes().find((p) => p.id === id()), id()))}
                class={`h-7 flex-row items-center rounded-full px-3 ${id() === pane() ? "bg-primary" : "bg-surface0"}`}
              >
                <Text class={`${TEXT_SIZE.sm} ${id() === pane() ? "text-primary-foreground" : "text-foreground"}`}>{label(id())}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </Scroll>
    </If>
  );
}

export type MobileTab = "inbox" | "machines";
export const MOBILE_TABS: { id: MobileTab; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "machines", label: "Machines" },
];

/** Where an item lands on the phone: a tab root (Activity under Inbox), else pushed on the current tab. */
const TAB_OF: Partial<Record<ViewId, MobileTab>> = { inbox: "inbox", activity: "inbox", machines: "machines" };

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
  const needs = () => counts(props.store).needs;
  const done = () => toastCounts(props.store).done;
  const settings = signal(false);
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
                      index() > 0 ? (
                        <View class="h-11 flex-row items-center gap-2 border-b border-hairline bg-background px-2">
                          <IconButton testID="mobile-back" icon="‹" label="Back" size="lg" onPress={() => props.nav.stacks[t().id].pop()} />
                          <Label class="flex-1" size="lg" tone="strong" truncate>{itemLabel(route)}</Label>
                          <IconButton testID="mobile-search" icon="⌕" label="Go to anything" size="lg" onPress={props.shell.openPalette} />
                        </View>
                      ) : undefined
                    }
                    class="flex-1"
                  >
                    <If when={index() === 0}>
                      {/* A tab root: the screen draws its own large title; settings sits at the top right. */}
                      <View class="flex-row items-center justify-end px-4 pt-2">
                        <RoundButton testID="mobile-settings" label="Settings" onPress={() => settings.set(true)}>
                          <Text class={`${TEXT_SIZE.base} text-foreground`}>⚙</Text>
                        </RoundButton>
                      </View>
                    </If>
                    <MobilePanes store={props.store} route={route} onPick={(item) => props.nav.stacks[t().id].replace(item)} />
                    <View testID="content" class="flex-1 flex-col pb-20">
                      <ScreenHost store={props.store} shell={props.shell} item={route} />
                    </View>
                  </NavPage>
                )}
              </NavStack>
            </View>
          )}
        </Each>
      </View>
      <View class="absolute bottom-4 left-0 right-0 items-center" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
        <View testID="bottombar" class={`h-[52px] flex-row items-center gap-1 bg-surface p-1 ${V3_RADIUS.pill}`}>
          <Tabs class="flex-row items-center gap-1" accessibilityLabel="Sections">
            <Each of={MOBILE_TABS}>
              {(t) => (
                <BaseTab
                  testID={`bottom-${t().id}`}
                  selected={props.nav.tab() === t().id}
                  onPress={() => props.nav.selectTab(t().id)}
                  accessibilityLabel={t().label}
                  class={`h-11 flex-row items-center gap-2 px-5 ${V3_RADIUS.pill} ${props.nav.tab() === t().id ? "bg-raised" : ""}`}
                >
                  <Label tone={props.nav.tab() === t().id ? "strong" : "muted"} medium>{t().label}</Label>
                  <If when={t().id === "inbox" && needs() > 0}>
                    <Pill testID="bottom-inbox-badge" label={String(needs())} tone="red" />
                  </If>
                  <If when={t().id === "inbox" && done() > 0}>
                    <Pill testID="bottom-inbox-done" label={`${done()} done`} tone="blue" />
                  </If>
                </BaseTab>
              )}
            </Each>
          </Tabs>
        </View>
      </View>
      <CardSheet testID="mobile-settings-sheet" open={settings()} onClose={() => settings.set(false)} title="Settings">
        <ThemeSetting testID="mobile-theme" />
      </CardSheet>
    </View>
  );
}

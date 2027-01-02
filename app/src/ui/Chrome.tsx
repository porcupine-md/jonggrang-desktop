// Terminal-style chrome (former attach parity): sidebar rows, tab bar, pane frame, hint bar.
// Optional since design-desktop-v2: the native desktop uses Desktop.tsx (Toolbar,
// SourceListItem, Inspector) and has no hint bar / ctrl+b hints.
import { Text, View } from "nsh";
import { Button as BaseButton, Tab as BaseTab, Tabs } from "nsh/base";
import type { JSX } from "nsh";
import { Mono, StatusGlyph, ContextMeter } from "./Mono";
import { type AgentStatus, type Hint, type Mode, MODE_BG, MODE_HINTS, TEXT_SIZE, TAB_STATUS, TONE_TEXT } from "./tokens";

// ---------------------------------------------------------------- Sidebar

export interface SidebarSectionProps {
  title: string;
  /** Right header action label (`grouped` / `priority`, `menu`). */
  action?: string;
  actionActive?: boolean;
  onAction?: () => void;
  /** Draw the `─` rule above (agents section). */
  rule?: boolean;
  children?: JSX.Element;
  testID?: string;
}

export function SidebarSection(props: SidebarSectionProps) {
  return (
    <View testID={props.testID} class={`flex-col ${props.rule ? "border-t border-sidebar-border" : ""}`}>
      <View class="h-6 flex-row items-center justify-between px-2">
        <Mono size="sm" tone="muted" bold>{props.title}</Mono>
        <If when={props.action}>
          <BaseButton testID={props.testID ? `${props.testID}-action` : undefined} onPress={props.onAction} accessibilityLabel={props.action!}>
            <Mono size="xs" tone={props.actionActive ? "accent" : "muted"}>{props.action!}</Mono>
          </BaseButton>
        </If>
      </View>
      {props.children}
    </View>
  );
}

export interface SpaceRowProps {
  name: string;
  status: AgentStatus;
  branch?: string;
  ahead?: number;
  behind?: number;
  /** Team token line: `5/6 done · 1 approval · 1 blocked`. */
  team?: string;
  focused?: boolean;
  unread?: boolean;
  /** Worktree child: `├─ ` or `└─ ` prefix. */
  tree?: "mid" | "last";
  /** Group toggle `▸`/`▾`: undefined = none. */
  expanded?: boolean;
  onToggle?: () => void;
  onPress?: () => void;
  testID?: string;
}

export function SidebarSpaceRow(props: SpaceRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      onPress={props.onPress}
      selected={props.focused}
      accessibilityLabel={props.name}
      class="flex-col px-2 py-0.5 hover:bg-sidebar-accent/50 selected:bg-sidebar-accent"
    >
      <View class="h-6 flex-row items-center gap-1">
        <If when={props.tree}>
          <Mono tone="muted">{props.tree === "last" ? "└─" : "├─"}</Mono>
        </If>
        <StatusGlyph status={props.status} />
        <Mono class="flex-1" truncate bold={props.focused} tone={props.focused ? "text" : "subtext"}>
          {props.tree ? props.branch ?? props.name : props.name}
        </Mono>
        <If when={props.unread}>
          <Mono tone="info">•</Mono>
        </If>
        <If when={props.expanded !== undefined}>
          <BaseButton testID={props.testID ? `${props.testID}-toggle` : undefined} onPress={props.onToggle} accessibilityLabel={props.expanded ? "collapse" : "expand"}>
            <Mono tone="accent">{props.expanded ? "▾" : "▸"}</Mono>
          </BaseButton>
        </If>
      </View>
      <If when={!props.tree && (props.branch || props.ahead || props.behind)}>
        <View class="flex-row items-center gap-1 pl-4">
          <Mono size="xs" tone={props.focused ? "review" : "muted"} truncate>{props.branch ?? ""}</Mono>
          <If when={props.ahead}>
            <Mono size="xs" tone="ok">{`↑${props.ahead}`}</Mono>
          </If>
          <If when={props.behind}>
            <Mono size="xs" tone="error">{`↓${props.behind}`}</Mono>
          </If>
        </View>
      </If>
      <If when={props.team}>
        <Mono size="xs" tone="muted" class="pl-4" truncate>{props.team!}</Mono>
      </If>
    </BaseButton>
  );
}

export interface AgentRowProps {
  name: string;
  status: AgentStatus;
  /** Pane title, else `machine · workspace · tab`. */
  location?: string;
  focused?: boolean;
  unread?: boolean;
  /** Context 0..1: shown only when given (parity: hover card / board). */
  context?: number;
  onPress?: () => void;
  testID?: string;
}

export function SidebarAgentRow(props: AgentRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      onPress={props.onPress}
      selected={props.focused}
      accessibilityLabel={props.name}
      class="flex-col px-2 py-0.5 hover:bg-sidebar-accent/50 selected:bg-sidebar-accent"
    >
      <View class="h-6 flex-row items-center gap-1">
        <StatusGlyph status={props.status} />
        <Mono class="flex-1" truncate bold tone={props.focused ? "text" : "subtext"}>{props.name}</Mono>
        <If when={props.unread}>
          <Mono tone="info">•</Mono>
        </If>
        <If when={props.context !== undefined}>
          <ContextMeter used={props.context!} />
        </If>
      </View>
      <If when={props.location}>
        <Mono size="xs" tone="muted" class="pl-4" truncate>{props.location!}</Mono>
      </If>
    </BaseButton>
  );
}

/** `─ proj ─────` group header in the agents section. */
export function SidebarGroupHeader(props: { label: string }) {
  return (
    <View class="h-6 flex-row items-center gap-1 px-2">
      <View class="h-px w-2 bg-surface1" />
      <Mono size="xs" tone="muted">{props.label.replace(/^jonggrang:/, "")}</Mono>
      <View class="h-px flex-1 bg-surface1" />
    </View>
  );
}

// ---------------------------------------------------------------- TabBar

export interface TabItem {
  id: string;
  label: string;
  /** Worst agent status in the tab, for the badge. */
  status?: AgentStatus;
  /** Generated label (muted) vs custom (overlay1). */
  generated?: boolean;
  zoomed?: boolean;
}

export interface TabProps extends TabItem {
  selected: boolean;
  onPress?: () => void;
  testID?: string;
}

export function Tab(props: TabProps) {
  const badge = () => (props.status ? TAB_STATUS[props.status] : undefined);
  const textClass = () =>
    props.selected
      ? "text-primary-foreground"
      : props.generated
        ? "text-subtext dark:text-muted-foreground"
        : "text-foreground dark:text-overlay1";
  return (
    <BaseTab
      testID={props.testID}
      selected={props.selected}
      onPress={props.onPress}
      accessibilityLabel={props.label}
      class="h-full min-w-16 flex-row items-center justify-center gap-1 px-2 bg-secondary selected:bg-primary"
    >
      <If when={badge() && badge()!.glyph}>
        <Text class={`font-mono ${TEXT_SIZE.sm} ${props.selected ? "text-primary-foreground" : TONE_TEXT[badge()!.tone]} ${badge()!.bold ? "font-bold" : ""}`}>
          {badge()!.glyph}
        </Text>
      </If>
      <Text class={`font-mono ${TEXT_SIZE.sm} ${textClass()}`}>{props.zoomed ? `${props.label} Z` : props.label}</Text>
    </BaseTab>
  );
}

export interface TabBarProps {
  tabs: TabItem[];
  selected: string;
  onSelect: (id: string) => void;
  onAdd?: () => void;
  /** Right segments (hostname, clock) in overlay1. */
  right?: string;
  testID?: string;
}

/** The 28pt desktop tab strip. */
export function TabBar(props: TabBarProps) {
  const id = props.testID ?? "tabbar";
  return (
    <View testID={id} class="h-7 flex-row items-center gap-1 bg-card">
      <Tabs accessibilityLabel="Tabs" orientation="horizontal" class="h-full flex-row gap-1">
        <Each of={props.tabs}>
          {(t) => (
            <Tab
              {...t()}
              testID={`${id}-${t().id}`}
              selected={props.selected === t().id}
              onPress={() => props.onSelect(t().id)}
            />
          )}
        </Each>
      </Tabs>
      <If when={props.onAdd}>
        <BaseButton testID={`${id}-add`} accessibilityLabel="New tab" onPress={props.onAdd} class="h-full items-center justify-center px-2 hover:bg-accent">
          <Mono tone="muted">+</Mono>
        </BaseButton>
      </If>
      <View class="flex-1" />
      <If when={props.right}>
        <Mono size="xs" tone="muted" class="px-2 text-overlay1">{props.right!}</Mono>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- PaneFrame

export interface PaneFrameProps {
  title?: string;
  /** Glyph before the title; omit (or `unknown`) for plain shells. */
  status?: AgentStatus;
  focused?: boolean;
  /** candi pane_borders=auto: borders only with 2+ panes. Default true. */
  bordered?: boolean;
  children?: JSX.Element;
  testID?: string;
}

/** A pane box: 1pt border (`ring` when focused, `overlay0` otherwise), title on the top border. */
export function PaneFrame(props: PaneFrameProps) {
  const bordered = () => props.bordered !== false;
  return (
    <View
      testID={props.testID}
      class={`relative flex-1 bg-background ${bordered() ? `border ${props.focused ? "border-ring" : "border-muted-foreground"}` : ""}`}
    >
      <View class={`flex-1 ${bordered() ? "pt-2" : ""}`}>{props.children}</View>
      <If when={bordered() && props.title}>
        <View class="absolute -top-2 left-2 flex-row items-center gap-1 bg-background px-1">
          <If when={props.status && props.status !== "unknown"}>
            <StatusGlyph status={props.status!} size="xs" bold />
          </If>
          <Text testID={props.testID ? `${props.testID}-title` : undefined} class={`font-mono ${TEXT_SIZE.xs} ${props.focused ? "text-primary font-bold" : "text-overlay1"}`}>
            {props.title!}
          </Text>
        </View>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- HintBar

export interface AgentCounts {
  agents: number;
  working?: number;
  idle?: number;
  blocked?: number;
  done?: number;
}

export interface HintBarProps {
  mode: Mode;
  /** Defaults to the mode's verbatim hints. */
  hints?: Hint[];
  counts?: AgentCounts;
  /** `3 panes · tab 2/4`. */
  panes?: string;
  /** `jonggrang <version>`. */
  version?: string;
  /** Narrow summary form `3 agents ◐1 ○1 ●1 ✔1`. */
  narrow?: boolean;
  testID?: string;
}

export function ModeBadge(props: { mode: Mode; testID?: string }) {
  return (
    <View testID={props.testID} class={`h-full justify-center px-1 ${MODE_BG[props.mode]}`}>
      <Text class={`font-mono font-bold ${TEXT_SIZE.xs} text-primary-foreground`}>{` ${props.mode} `}</Text>
    </View>
  );
}

function Sep() {
  return <Text class={`font-mono ${TEXT_SIZE.xs} text-surface1`}> │ </Text>;
}

function Count(props: { n?: number; text: string; tone: "warn" | "muted" | "error" | "ok" }) {
  return (
    <If when={props.n}>
      <Mono size="xs" tone="muted">{" · "}</Mono>
      <Mono size="xs" tone={props.tone} bold>{`${props.n} ${props.text}`}</Mono>
    </If>
  );
}

/** The 22pt bottom bar: mode badge, key hints, agent summary, panes, version. */
export function HintBar(props: HintBarProps) {
  const hints = () => props.hints ?? MODE_HINTS[props.mode];
  const c = () => props.counts;
  return (
    <View testID={props.testID ?? "hintbar"} class="h-[22px] flex-row items-center overflow-hidden bg-card">
      <ModeBadge mode={props.mode} testID={`${props.testID ?? "hintbar"}-mode`} />
      <View class="flex-1 flex-row items-center gap-4 overflow-hidden px-2">
        <Each of={hints()}>
          {(hint) => (
            <View class="flex-row gap-1">
              <Mono size="xs" tone="accent" bold>{hint().key}</Mono>
              <Text class={`font-mono ${TEXT_SIZE.xs} text-overlay1`}>{hint().label}</Text>
            </View>
          )}
        </Each>
      </View>
      <If when={c()}>
        <View testID={`${props.testID ?? "hintbar"}-counts`} class="flex-row items-center">
          <Mono size="xs" tone="subtext">{`${c()!.agents} agents`}</Mono>
          <If when={props.narrow}>
            <If when={c()!.working}><Mono size="xs" tone="warn" bold>{` ◐${c()!.working}`}</Mono></If>
            <If when={c()!.idle}><Mono size="xs" tone="muted" bold>{` ○${c()!.idle}`}</Mono></If>
            <If when={c()!.blocked}><Mono size="xs" tone="error" bold>{` ●${c()!.blocked}`}</Mono></If>
            <If when={c()!.done}><Mono size="xs" tone="ok" bold>{` ✔${c()!.done}`}</Mono></If>
          </If>
          <If when={!props.narrow}>
            <Count n={c()!.working} text="working" tone="warn" />
            <Count n={c()!.idle} text="idle" tone="muted" />
            <Count n={c()!.blocked} text="blocked" tone="error" />
            <Count n={c()!.done} text="done" tone="ok" />
          </If>
        </View>
      </If>
      <If when={props.panes}>
        <Sep />
        <Mono size="xs" tone="subtext">{props.panes!}</Mono>
      </If>
      <If when={props.version}>
        <Sep />
        <Mono size="xs" tone="muted" class="pr-2">{`jonggrang ${props.version}`}</Mono>
      </If>
    </View>
  );
}

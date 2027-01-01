// v3 ui kit (design/previews/v3/system-components.png, design/pencil-v3.txt).
// Inter for all chrome, JetBrains Mono only for keys; neutral surfaces, one colour
// per status, radius 4/6/12/full, no shadows. Status marks are drawn shapes, never
// font glyphs. Older screens keep the v2 components (Controls, Chrome, Desktop …)
// until their own v3 task moves them here.
import { Text, View } from "nsh";
import { Button as BaseButton, Sheet as BaseSheet } from "nsh/base";
import type { JSX } from "nsh";
import {
  type V3Status,
  type V3TextSize,
  type V3Tone,
  V3_RADIUS,
  V3_STATUS_LABEL,
  V3_TEXT,
  V3_TEXT_TONE,
  projectColor,
  v3Dimmed,
} from "./tokens";
import { Icon, type IconName } from "./Icons";

// ---------------------------------------------------------------- Label

export interface LabelProps {
  children?: JSX.Element;
  size?: V3TextSize;
  tone?: V3Tone;
  /** 500 weight (row names); sizes lg/xl/title are already bold. */
  medium?: boolean;
  /** Ellipsize on one line. */
  truncate?: boolean;
  class?: string;
  testID?: string;
}

/** Proportional (Inter) text in the v3 type scale; default md, `text` tone. */
export function Label(props: LabelProps) {
  return (
    <Text
      testID={props.testID}
      class={`font-sans ${V3_TEXT[props.size ?? "md"]} ${V3_TEXT_TONE[props.tone ?? "text"]} ${props.medium ? "font-medium" : ""} ${props.truncate ? "line-clamp-1" : ""} ${props.class ?? ""}`}
    >
      {props.children}
    </Text>
  );
}

// ---------------------------------------------------------------- Pill

export type PillTone = "amber" | "red" | "blue" | "violet" | "green" | "neutral";

const PILL_BOX: Record<PillTone, string> = {
  amber: "bg-tone-amber-bg",
  red: "bg-tone-red-bg",
  blue: "bg-primary/20",
  violet: "bg-tone-violet-bg",
  green: "bg-tone-green/20",
  neutral: "bg-raised",
};
const PILL_TEXT: Record<PillTone, string> = {
  amber: "text-tone-amber",
  red: "text-tone-red",
  blue: "text-tone-blue",
  violet: "text-tone-violet",
  green: "text-tone-green",
  neutral: "text-muted-foreground",
};

export interface PillProps {
  label: string;
  tone?: PillTone;
  testID?: string;
}

/** A small tinted label: "Needs you" (amber), "Failed" (red), counts, modes. */
export function Pill(props: PillProps) {
  const tone = () => props.tone ?? "neutral";
  return (
    <View testID={props.testID} accessibilityLabel={props.label} class={`h-[18px] flex-row items-center px-1.5 ${V3_RADIUS.row} ${PILL_BOX[tone()]}`}>
      <Text class={`font-sans text-[11px] leading-[14px] font-medium ${PILL_TEXT[tone()]}`}>{props.label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- StatePill

/** The agent states a pill shows (the store's AgentState; ui/ imports no store types). */
export type PillState = "needs-you" | "failed" | "blocked" | "working" | "idle" | "done";

/** State → pill label and tone (v5 §1.1: text only, no glyph; idle is neutral). */
export const STATE_PILL_STYLE: Record<PillState, { label: string; tone: PillTone }> = {
  "needs-you": { label: "Needs you", tone: "amber" },
  failed: { label: "Failed", tone: "red" },
  blocked: { label: "Blocked", tone: "violet" },
  working: { label: "Working", tone: "blue" },
  idle: { label: "Idle", tone: "neutral" },
  done: { label: "Done", tone: "green" },
};

export interface StatePillProps {
  state: PillState;
  /** Override the label (e.g. "Needs you · 2"); the tone still follows the state. */
  label?: string;
  testID?: string;
}

/** The one agent-state pill for the header, cards, palette and drawer: tinted text, no glyph. */
export function StatePill(props: StatePillProps) {
  const st = () => STATE_PILL_STYLE[props.state] ?? STATE_PILL_STYLE.idle;
  const label = () => props.label ?? st().label;
  return (
    <View testID={props.testID} accessibilityLabel={label()} class={`h-[18px] shrink-0 flex-row items-center px-2 ${V3_RADIUS.sm} ${PILL_BOX[st().tone]}`}>
      <Text class={`font-sans text-[12px] leading-[18px] font-medium ${PILL_TEXT[st().tone]}`}>{label()}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Spinner

const SPINNER_BORDER: Partial<Record<V3Tone, string>> = {
  blue: "border-tone-blue/25 border-t-tone-blue",
  amber: "border-tone-amber/25 border-t-tone-amber",
  red: "border-tone-red/25 border-t-tone-red",
  green: "border-tone-green/25 border-t-tone-green",
  muted: "border-muted-foreground/25 border-t-muted-foreground",
  faint: "border-faint/25 border-t-faint",
};

export interface SpinnerProps {
  /** Box size in points (default 10). */
  size?: number;
  /** blue (default), amber, red, green, muted or faint. */
  tone?: V3Tone;
  /** Accessible name (default "Working"); pass "" when a label sits beside it. */
  label?: string;
  testID?: string;
}

/** The working mark: an animated arc (a ring with one bright quarter), no glyph. */
export function Spinner(props: SpinnerProps) {
  const size = () => props.size ?? 10;
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.label ?? "Working"}
      class={`rounded-full ${size() >= 14 ? "border-2" : "border-[1.5px]"} ${SPINNER_BORDER[props.tone ?? "blue"] ?? SPINNER_BORDER.blue}`}
      style={{ width: size(), height: size(), animationName: "spin", animationDuration: 900, animationIterationCount: "infinite", animationTimingFunction: "linear", animationFrameRate: 30 }}
    />
  );
}

// ---------------------------------------------------------------- StatusIndicator

export interface StatusIndicatorProps {
  status: V3Status;
  /** Draw the hollow faint dot for idle (default true). Rows pass false: idle rows only dim. */
  showIdle?: boolean;
  testID?: string;
}

/**
 * The one v3 status mark: blue spinner = working, blue dot = done (unseen),
 * amber "Needs you" pill, red "Failed" pill, hollow faint dot = idle.
 * Map the resolver's AgentStatus with `v3Status(resolveAgentStatus(…))`.
 */
export function StatusIndicator(props: StatusIndicatorProps) {
  const s = () => props.status;
  const label = () => V3_STATUS_LABEL[s()];
  return (
    <View testID={props.testID} accessibilityLabel={label()} class="flex-row items-center justify-center">
      <If when={s() === "working"}>
        <Spinner testID={props.testID ? `${props.testID}-spinner` : undefined} label="" />
      </If>
      <If when={s() === "done"}>
        <View testID={props.testID ? `${props.testID}-dot` : undefined} class="h-[7px] w-[7px] rounded-full bg-tone-blue" />
      </If>
      <If when={s() === "needs-you"}>
        <Pill label={label()} tone="amber" />
      </If>
      <If when={s() === "failed"}>
        <Pill label={label()} tone="red" />
      </If>
      <If when={s() === "idle" && props.showIdle !== false}>
        <View testID={props.testID ? `${props.testID}-idle` : undefined} class="h-[7px] w-[7px] rounded-full border border-faint" />
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- avatars

export interface LetterAvatarProps {
  /** Project name: gives the letter and, unless `color` is set, a stable colour. */
  name: string;
  letter?: string;
  /** A background class (`bg-tone-teal` …); default `projectColor(name)`. */
  color?: string;
  /** 16 (sidebar), 20 (inbox), 28 (cards). */
  size?: 16 | 20 | 28;
  testID?: string;
}

const AVATAR_BOX: Record<16 | 20 | 28, string> = { 16: "h-4 w-4", 20: "h-5 w-5", 28: "h-7 w-7" };
const AVATAR_TEXT: Record<16 | 20 | 28, string> = {
  16: "text-[10px] leading-[12px]",
  20: "text-[11px] leading-[14px]",
  28: "text-[14px] leading-[18px]",
};

/** A project's letter on its project colour (rounded square). */
export function LetterAvatar(props: LetterAvatarProps) {
  const size = () => props.size ?? 16;
  const letter = () => (props.letter ?? props.name.trim().charAt(0) ?? "?").toUpperCase();
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.name}
      class={`items-center justify-center ${V3_RADIUS.sm} ${AVATAR_BOX[size()]} ${props.color ?? projectColor(props.name)}`}
    >
      <Text class={`font-sans font-bold text-on-tone ${AVATAR_TEXT[size()]}`}>{letter()}</Text>
    </View>
  );
}

/** The letter a harness shows in its avatar: claude C, pi π, codex X, any other harness its
 * first letter (upper case). Empty: the `fallback` name's first letter, else "?". Never "·". */
export function harnessLetter(harness: string | null | undefined, fallback?: string): string {
  const h = (harness ?? "").trim().toLowerCase();
  if (h === "pi") return "π";
  if (h === "codex") return "X";
  const src = h || (fallback ?? "").trim();
  return src.charAt(0).toUpperCase() || "?";
}

/** Box + letter classes of a harness avatar (full literals for `nsh build`). */
export interface HarnessColors {
  box: string;
  text: string;
}

const HARNESS_COLORS: Record<string, HarnessColors> = {
  claude: { box: "bg-harness-claude-bg", text: "text-harness-claude" },
  pi: { box: "bg-harness-pi-bg", text: "text-harness-pi" },
  codex: { box: "bg-tone-green/20", text: "text-tone-green" },
};
/** Other harnesses: a stable tint (never red, red means failed). */
const HARNESS_TINTS: HarnessColors[] = [
  { box: "bg-tone-blue/20", text: "text-tone-blue" },
  { box: "bg-tone-teal/20", text: "text-tone-teal" },
  { box: "bg-tone-amber/20", text: "text-tone-amber" },
  { box: "bg-tone-green/20", text: "text-tone-green" },
];
const HARNESS_NONE: HarnessColors = { box: "bg-raised", text: "text-muted-foreground" };

/** The tinted square a harness draws in (claude orange-brown, pi slate, codex green, others a
 * stable tint from the name; no harness = neutral raised). */
export function harnessColors(harness: string | null | undefined): HarnessColors {
  const h = (harness ?? "").trim().toLowerCase();
  if (!h) return HARNESS_NONE;
  const known = HARNESS_COLORS[h];
  if (known) return known;
  let i = 0;
  for (const c of h) i = (i * 31 + c.charCodeAt(0)) >>> 0;
  return HARNESS_TINTS[i % HARNESS_TINTS.length];
}

export interface HarnessIconProps {
  /** claude, pi, codex …; empty or null when unknown (then `name` gives the letter). */
  harness: string | null | undefined;
  /** The agent's name, for the letter when the harness is unknown. */
  name?: string;
  /** 16 (rows, tabs), 20 (inbox, palette) or 28 (phone agent rows). */
  size?: 16 | 20 | 28;
  testID?: string;
}

const HARNESS_BOX: Record<16 | 20 | 28, string> = { 16: "h-4 w-4 rounded-[4px]", 20: "h-5 w-5 rounded-[4px]", 28: "h-7 w-7 rounded-[6px]" };
const HARNESS_TEXT: Record<16 | 20 | 28, string> = {
  16: "text-[10px] leading-[12px]",
  20: "text-[11px] leading-[14px]",
  28: "text-[13px] leading-[18px]",
};

/** The agent's harness as a tinted square with its letter (mockups: Claude orange-brown "C",
 * Pi slate "π"). No brand art. */
export function HarnessIcon(props: HarnessIconProps) {
  const size = () => props.size ?? 16;
  const colors = () => harnessColors(props.harness);
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.harness || props.name || "agent"}
      class={`items-center justify-center ${HARNESS_BOX[size()]} ${colors().box}`}
    >
      <Text class={`font-sans font-bold ${HARNESS_TEXT[size()]} ${colors().text}`}>{harnessLetter(props.harness, props.name)}</Text>
    </View>
  );
}

/** Alias: the harness avatar by its mockup name. */
export const HarnessAvatar = HarnessIcon;

// ---------------------------------------------------------------- ActionButton

/** primary = blue; neutral = raised fill; ghost = text only; outline = hairline border, no
 * fill ("Allow for session"); attention = amber (Yes on a confirm); danger = red tint with
 * red text (Stop agent, Deny). */
export type ActionKind = "primary" | "neutral" | "ghost" | "outline" | "attention" | "danger";
/** sm 22pt (pane header Yes/No), md 28pt (desktop), lg 44pt (touch). */
export type ActionSize = "sm" | "md" | "lg";

const ACTION_BOX: Record<ActionKind, string> = {
  primary: "bg-tone-blue hover:opacity-90",
  neutral: "bg-raised hover:bg-surface1",
  ghost: "hover:bg-raised",
  outline: "border border-hairline hover:bg-raised",
  attention: "bg-tone-amber hover:opacity-90",
  danger: "bg-tone-red-bg hover:opacity-90",
};
const ACTION_TEXT: Record<ActionKind, string> = {
  primary: "text-on-tone",
  neutral: "text-strong",
  ghost: "text-foreground",
  outline: "text-strong",
  attention: "text-on-tone",
  danger: "text-tone-red",
};
const ACTION_ICON: Record<ActionKind, "on-tone" | "strong" | "foreground" | "tone-red"> = {
  primary: "on-tone",
  neutral: "strong",
  ghost: "foreground",
  outline: "strong",
  attention: "on-tone",
  danger: "tone-red",
};
const ACTION_HINT: Record<ActionKind, string> = {
  primary: "bg-on-tone/20 text-on-tone",
  neutral: "bg-surface1 text-muted-foreground",
  ghost: "bg-raised text-muted-foreground",
  outline: "bg-raised text-muted-foreground",
  attention: "bg-on-tone/20 text-on-tone",
  danger: "bg-tone-red/15 text-tone-red",
};
const ACTION_SIZE: Record<ActionSize, string> = { sm: "h-[22px] px-2", md: "h-7 px-3", lg: "h-11 px-4" };
const ACTION_TEXT_SIZE: Record<ActionSize, string> = {
  sm: "text-[12px] leading-[16px]",
  md: "text-[13px] leading-[18px]",
  lg: "text-[15px] leading-[20px]",
};

export interface ActionButtonProps {
  label: string;
  kind?: ActionKind;
  size?: ActionSize;
  /** Text after the label (`›` on "Open pane ›"). */
  trailing?: string;
  /** A drawn line icon before the label (v5 §13: no text glyphs as icons). */
  icon?: IconName;
  /** A key cap after the label ("esc", "1", "⌘⏎"), tinted to the button. */
  keyHint?: string;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** The v3 button (radius 6, no border, no shadow). */
export function ActionButton(props: ActionButtonProps) {
  const k = () => props.kind ?? "neutral";
  const s = () => props.size ?? "md";
  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled}
      busy={props.busy}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`flex-row items-center justify-center gap-1 ${V3_RADIUS.row} ${ACTION_SIZE[s()]} ${ACTION_BOX[k()]} ${props.disabled ? "opacity-50" : ""}`}
    >
      <If when={props.icon}>
        <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name={props.icon!} size={s() === "lg" ? 16 : 14} color={ACTION_ICON[k()]} />
      </If>
      <Text class={`font-sans font-medium ${ACTION_TEXT_SIZE[s()]} ${ACTION_TEXT[k()]}`}>{props.label}</Text>
      <If when={props.trailing}>
        <Text class={`font-sans ${ACTION_TEXT_SIZE[s()]} ${ACTION_TEXT[k()]}`}>{props.trailing!}</Text>
      </If>
      <If when={props.keyHint}>
        <Text testID={props.testID ? `${props.testID}-hint` : undefined} class={`ml-0.5 rounded-[3px] px-1 font-mono text-[10px] leading-[14px] ${ACTION_HINT[k()]}`}>{props.keyHint!}</Text>
      </If>
    </BaseButton>
  );
}

// ---------------------------------------------------------------- TabChip

export interface TabChipProps {
  label: string;
  harness?: string;
  status?: V3Status;
  active?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** A top-bar tab as a rounded chip: harness icon, name, status (idle shows nothing). */
export function TabChip(props: TabChipProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.active ? "bg-raised" : "hover:bg-surface"}`}
    >
      <If when={props.harness}>
        <HarnessIcon harness={props.harness!} />
      </If>
      <Label tone={props.active ? "strong" : "muted"} medium={props.active} truncate>{props.label}</Label>
      <If when={props.status && props.status !== "idle"}>
        <StatusIndicator testID={props.testID ? `${props.testID}-status` : undefined} status={props.status!} showIdle={false} />
      </If>
    </BaseButton>
  );
}

// ---------------------------------------------------------------- sidebar

export interface SidebarGroupProps {
  /** Small grey group label (machine name, "Spaces", "Agents"). */
  label: string;
  /** Optional right-side control (a + button). */
  trailing?: JSX.Element;
  children?: JSX.Element;
  testID?: string;
}

/** A sidebar section: a small uppercase grey label, then its rows. No borders, no twisties. */
export function SidebarGroup(props: SidebarGroupProps) {
  return (
    <View testID={props.testID} class="flex-col gap-0.5">
      <View class="h-6 flex-row items-center justify-between px-2">
        <Label size="xs" tone="faint">{props.label.toUpperCase()}</Label>
        {props.trailing}
      </View>
      {props.children}
    </View>
  );
}

export interface SidebarRowProps {
  label: string;
  /** Leading element (an icon or avatar). */
  leading?: JSX.Element;
  /** Count at the right; red pill when `countTone` is red (Inbox needs-you count). */
  count?: number;
  countTone?: PillTone;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** A plain sidebar nav row (Inbox, Board, Files): 28pt, selected = raised fill. */
export function SidebarRow(props: SidebarRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      {props.leading}
      <Label class="flex-1" tone={props.selected ? "strong" : "text"} truncate>{props.label}</Label>
      <If when={props.count !== undefined && props.count > 0}>
        <Pill testID={props.testID ? `${props.testID}-count` : undefined} label={String(props.count)} tone={props.countTone ?? "neutral"} />
      </If>
    </BaseButton>
  );
}

export interface ProjectRowProps {
  name: string;
  /** Muted right-hand meta: `main · 3`. */
  meta?: string;
  /** Avatar background class; default `projectColor(name)`. */
  color?: string;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** A project row: letter avatar, name, muted branch · count at the right. */
export function ProjectRow(props: ProjectRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.name}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.selected ? "bg-raised" : "hover:bg-surface"}`}
    >
      <LetterAvatar name={props.name} color={props.color} />
      <Label class="flex-1" tone="strong" medium truncate>{props.name}</Label>
      <If when={props.meta}>
        <Label size="sm" tone="faint">{props.meta!}</Label>
      </If>
    </BaseButton>
  );
}

export interface AgentRowItemProps {
  name: string;
  /** The agent's task title (muted). */
  task?: string;
  harness?: string;
  status: V3Status;
  /** `4m`, `2h`. */
  age?: string;
  selected?: boolean;
  /** Indent under a project row (sidebar tree). */
  indent?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** An agent row (28pt): harness icon, bold name, muted task, status, age. Idle = dimmed, no mark. */
export function AgentRow(props: AgentRowItemProps) {
  const dim = () => v3Dimmed(props.status);
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.name}
      selected={props.selected}
      onPress={props.onPress}
      class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.indent ? "ml-2" : ""} ${props.selected ? "bg-raised" : "hover:bg-surface"} ${dim() ? "opacity-60" : ""}`}
    >
      <HarnessIcon testID={props.testID ? `${props.testID}-avatar` : undefined} harness={props.harness} name={props.name} />
      <View class="flex-1 flex-row items-center gap-2">
        <Label tone={dim() ? "muted" : "strong"} medium={!dim()} truncate>{props.name}</Label>
        <If when={props.task}>
          <Label class="flex-1" tone={dim() ? "faint" : "muted"} truncate>{props.task!}</Label>
        </If>
      </View>
      <StatusIndicator testID={props.testID ? `${props.testID}-status` : undefined} status={props.status} showIdle={false} />
      <If when={props.age}>
        <Label size="sm" tone="faint">{props.age!}</Label>
      </If>
    </BaseButton>
  );
}

// ---------------------------------------------------------------- mobile lists

export interface InsetCardProps {
  children?: JSX.Element;
  /** 12pt inner padding (default none: grouped rows bring their own). */
  padded?: boolean;
  class?: string;
  testID?: string;
}

/** A surface card, radius 12, no border, no shadow (mobile lists, inbox cards). */
export function InsetCard(props: InsetCardProps) {
  return (
    <View testID={props.testID} class={`flex-col overflow-hidden bg-surface ${V3_RADIUS.card} ${props.padded ? "p-3" : ""} ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}

export interface GroupedListProps {
  /** Small grey header above the card. */
  title?: string;
  /** Right side of the header (a + button). */
  trailing?: JSX.Element;
  /** Muted text under the card. */
  footer?: string;
  children?: JSX.Element;
  testID?: string;
}

/** An iOS-style grouped list: header, inset card of GroupedRows, footer. */
export function GroupedList(props: GroupedListProps) {
  return (
    <View testID={props.testID} class="flex-col gap-1.5">
      <If when={props.title || props.trailing}>
        <View class="flex-row items-center justify-between px-4">
          <Label size="xs" tone="faint">{(props.title ?? "").toUpperCase()}</Label>
          {props.trailing}
        </View>
      </If>
      <InsetCard>{props.children}</InsetCard>
      <If when={props.footer}>
        <Label class="px-4" size="sm" tone="muted">{props.footer!}</Label>
      </If>
    </View>
  );
}

export interface GroupedRowProps {
  title: string;
  subtitle?: string;
  leading?: JSX.Element;
  /** Status, count, value … before the chevron. */
  trailing?: JSX.Element;
  chevron?: boolean;
  /** Dim the row (idle agent). */
  dim?: boolean;
  /** The last row draws no bottom hairline. */
  last?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** A 56pt touch row in a GroupedList; hairline between rows. */
export function GroupedRow(props: GroupedRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      class={`min-h-14 flex-row items-center gap-3 px-4 py-2 hover:bg-raised ${props.last ? "" : "border-b border-hairline"} ${props.dim ? "opacity-60" : ""}`}
    >
      {props.leading}
      <View class="flex-1 flex-col">
        <Label tone="strong" medium truncate>{props.title}</Label>
        <If when={props.subtitle}>
          <Label size="sm" tone="muted" truncate>{props.subtitle!}</Label>
        </If>
      </View>
      {props.trailing}
      <If when={props.chevron}>
        <Label tone="faint">›</Label>
      </If>
    </BaseButton>
  );
}

// ---------------------------------------------------------------- KeyCapsule

export interface KeyCapItem {
  id: string;
  label: string;
}

/** The v3 mobile key row (README §6.2 keys, v3 order). */
export const V3_KEYS: KeyCapItem[] = [
  { id: "esc", label: "esc" },
  { id: "ctrl", label: "ctrl" },
  { id: "alt", label: "alt" },
  { id: "tab", label: "tab" },
  { id: "shift+tab", label: "⇧tab" },
  { id: "up", label: "↑" },
  { id: "down", label: "↓" },
  { id: "ctrl+c", label: "^C" },
];

export interface KeyCapProps {
  label: string;
  /** Armed modifier (sticky ctrl / alt). */
  active?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** One mono key (no box; armed keys get a blue chip). */
export function KeyCap(props: KeyCapProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      onPress={props.onPress}
      class={`h-8 min-w-8 items-center justify-center px-2 rounded-full ${props.active ? "bg-tone-blue" : "hover:bg-surface1"}`}
    >
      <Text class={`font-mono text-[13px] leading-[18px] ${props.active ? "text-on-tone" : "text-foreground"}`}>{props.label}</Text>
    </BaseButton>
  );
}

// ---------------------------------------------------------------- KeyChip

export interface KeyChipProps {
  /** The key as shown: "N", "⌘\\", "esc", "⌘⌥←→". Glyphs stay text here (v5 §13). */
  keys: string;
  /** Hint after the chip: "split", "to stop". */
  label?: string;
  testID?: string;
}

/** A keyboard shortcut chip (mono key in a hairline box), with an optional muted hint. */
export function KeyChip(props: KeyChipProps) {
  return (
    <View testID={props.testID} accessibilityLabel={props.label ? `${props.keys} ${props.label}` : props.keys} class="shrink-0 flex-row items-center gap-1.5">
      <View testID={props.testID ? `${props.testID}-key` : undefined} class={`h-[18px] min-w-[18px] flex-row items-center justify-center px-1 border border-hairline bg-raised ${V3_RADIUS.sm}`}>
        <Text class="font-mono text-[11px] leading-[14px] text-muted-foreground">{props.keys}</Text>
      </View>
      <If when={props.label}>
        <Text class="font-sans text-[12px] leading-[16px] text-muted-foreground">{props.label}</Text>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- CheckStrip

export type CheckState = "ok" | "failed" | "running" | "pending";

export interface CheckStep {
  id: string;
  label: string;
  state: CheckState;
}

/** The default order of a task's checks. */
export const CHECK_STEPS = ["Leases", "Gate", "Review", "Commit"] as const;

/** Build the four default steps from their states (missing ones are pending). */
export function checkSteps(states: Partial<Record<"leases" | "gate" | "review" | "commit", CheckState>>): CheckStep[] {
  return CHECK_STEPS.map((label) => {
    const id = label.toLowerCase() as "leases" | "gate" | "review" | "commit";
    return { id, label, state: states[id] ?? "pending" };
  });
}

const CHECK_MARK: Record<Exclude<CheckState, "running">, { icon: IconName; tone: V3Tone }> = {
  ok: { icon: "circle-check", tone: "green" },
  failed: { icon: "circle-x", tone: "red" },
  pending: { icon: "circle-dashed", tone: "faint" },
};

export interface CheckStripProps {
  steps: CheckStep[];
  /** Right-aligned "last run 10:58" slot (the gate event time); hidden when absent. */
  lastRun?: string;
  testID?: string;
}

/**
 * Leases › Gate › Review › Commit: green circle-check, red circle-x, blue spinner (running),
 * faint dashed circle (pending), chevron separators, and a "last run" slot on the right.
 */
export function CheckStrip(props: CheckStripProps) {
  const id = () => props.testID ?? "checks";
  return (
    <View testID={props.testID} class="flex-row items-center gap-1.5">
      <Each of={props.steps}>
        {(st, i) => (
          <View testID={`${id()}-${st().id}`} accessibilityLabel={`${st().label}: ${st().state}`} class="flex-row items-center gap-1.5">
            <If when={i() > 0}>
              <Icon name="chevron" size={12} tone="faint" />
            </If>
            <If when={st().state === "running"}>
              <View class="h-[14px] w-[14px] items-center justify-center">
                <Spinner testID={`${id()}-${st().id}-spinner`} size={11} label="" />
              </View>
            </If>
            <If when={st().state !== "running"}>
              <Icon
                testID={`${id()}-${st().id}-icon`}
                name={CHECK_MARK[st().state as Exclude<CheckState, "running">].icon}
                tone={CHECK_MARK[st().state as Exclude<CheckState, "running">].tone}
                size={14}
              />
            </If>
            <Text class={`font-sans text-[12px] leading-[16px] ${st().state === "pending" ? "text-faint" : "text-foreground"}`}>{st().label}</Text>
          </View>
        )}
      </Each>
      <If when={props.lastRun}>
        <View class="flex-1" />
        <Text testID={`${id()}-last`} class="font-sans text-[11px] leading-[14px] text-faint">{`last run ${props.lastRun}`}</Text>
      </If>
    </View>
  );
}

export interface KeyCapsuleProps {
  keys?: KeyCapItem[];
  /** Key ids shown as armed (sticky modifiers). */
  active?: string[];
  onKey: (id: string) => void;
  /** Round buttons after the capsule (keyboard, compose). */
  trailing?: JSX.Element;
  testID?: string;
}

/** The floating key capsule over the terminal's bottom edge: mono keys in one raised pill. */
export function KeyCapsule(props: KeyCapsuleProps) {
  const id = () => props.testID ?? "keycapsule";
  return (
    <View testID={props.testID} class="flex-row items-center gap-2">
      <View class={`h-10 flex-row items-center px-1 bg-raised ${V3_RADIUS.pill}`}>
        <Each of={props.keys ?? V3_KEYS}>
          {(k) => (
            <KeyCap
              testID={`${id()}-${k().id}`}
              label={k().label}
              active={(props.active ?? []).includes(k().id)}
              onPress={() => props.onKey(k().id)}
            />
          )}
        </Each>
      </View>
      {props.trailing}
    </View>
  );
}

export interface RoundButtonProps {
  /** Accessible name. */
  label: string;
  /** What is drawn inside (an icon or a short mono glyph). */
  children?: JSX.Element;
  onPress?: () => void;
  testID?: string;
}

/** A 40pt round raised button (key bar keyboard / compose, send). */
export function RoundButton(props: RoundButtonProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`h-10 w-10 items-center justify-center bg-raised ${V3_RADIUS.pill} hover:bg-surface1`}
    >
      {props.children}
    </BaseButton>
  );
}

// ---------------------------------------------------------------- Banner

export type BannerTone = "amber" | "red" | "blue";

const BANNER_BOX: Record<BannerTone, string> = {
  amber: "bg-tone-amber-bg",
  red: "bg-tone-red-bg",
  blue: "bg-primary/15",
};
const BANNER_TITLE: Record<BannerTone, V3Tone> = { amber: "amber", red: "red", blue: "blue" };

export interface BannerProps {
  title: string;
  message?: string;
  /** Amber = needs you (default), red = failed / error, blue = info. */
  tone?: BannerTone;
  /** Buttons at the right (Yes / No, Open). */
  actions?: JSX.Element;
  onPress?: () => void;
  testID?: string;
}

/** A tinted strip under a header (mobile needs-you, connection errors). Amber for attention, never red. */
export function Banner(props: BannerProps) {
  const tone = () => props.tone ?? "amber";
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      class={`flex-row items-center gap-3 px-3 py-2 ${V3_RADIUS.row} ${BANNER_BOX[tone()]}`}
    >
      <View class="flex-1 flex-col">
        <Label tone={BANNER_TITLE[tone()]} medium truncate>{props.title}</Label>
        <If when={props.message}>
          <Label size="sm" tone="text" truncate>{props.message!}</Label>
        </If>
      </View>
      <If when={props.actions}>
        <View class="flex-row items-center gap-2">{props.actions}</View>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- CardSheet (v3 bottom sheet)

export interface CardSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** Detents (fractions of the screen), e.g. [0.5, 1]. */
  detents?: number[];
  footer?: JSX.Element;
  children?: JSX.Element;
  testID?: string;
}

/** The v3 bottom sheet: raised surface, radius 12 top, grabber, no border, no shadow.
 * (Overlays' BottomSheet stays the v2 one for screens not yet on v3.) */
export function CardSheet(props: CardSheetProps) {
  return (
    <BaseSheet
      testID={props.testID}
      open={props.open}
      side="bottom"
      detents={props.detents as any}
      grabber
      grabberClass="h-1 w-9 rounded-full bg-faint"
      accessibilityLabel={props.title}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropClass="bg-background/60"
      popupClass="flex-col bg-raised rounded-t-[12px]"
      footer={props.footer}
      footerClass="flex-row justify-end gap-2 px-4 pb-4 pt-2"
    >
      <If when={props.title}>
        <View class="flex-row items-center px-4 pb-2 pt-3">
          <Label size="lg" tone="strong">{props.title!}</Label>
        </View>
      </If>
      <View class="flex-1 px-4 pb-3">{props.children}</View>
    </BaseSheet>
  );
}

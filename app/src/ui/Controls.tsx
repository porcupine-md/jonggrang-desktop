import { Text, View } from "nsh";
import { Button as BaseButton, Tab, Tabs } from "nsh/base";
import type { JSX } from "nsh";
import { Mono } from "./Mono";
import { Icon, iconFor } from "./Icons";
import { type TextSize, type Tone, TEXT_SIZE, TONE_BORDER, TONE_TEXT, TONE_TINT, TONE_BG, V3_RADIUS } from "./tokens";

// ---------------------------------------------------------------- Badge

export type BadgeVariant = "solid" | "tint" | "outline";

export interface BadgeProps {
  label: string;
  tone?: Tone;
  variant?: BadgeVariant;
  bold?: boolean;
  testID?: string;
}

/** A small pill (`--radius-sm`, text-2xs): counts, harness, mode, `read-only`. */
export function Badge(props: BadgeProps) {
  const tone = () => props.tone ?? "muted";
  const v = () => props.variant ?? "tint";
  const box = () =>
    v() === "solid" ? TONE_BG[tone()] : v() === "outline" ? `border ${TONE_BORDER[tone()]}` : TONE_TINT[tone()];
  const text = () => (v() === "solid" ? "text-primary-foreground" : TONE_TEXT[tone()]);
  return (
    <View testID={props.testID} class={`flex-row items-center rounded-sm px-1.5 ${box()}`}>
      <Text class={`font-mono ${TEXT_SIZE["2xs"]} ${text()} ${props.bold ? "font-bold" : ""}`}>{props.label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Button

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

// v3 (design/pencil-v3.txt Button, system-components.png): primary = $v3-blue with $v3-on-accent text,
// radius 6, Inter medium label; the same as Kit's ActionButton kind="primary", so every screen agrees.
const BTN_BOX: Record<ButtonVariant, string> = {
  primary: "bg-tone-blue hover:opacity-90",
  secondary: "bg-secondary hover:bg-surface1",
  outline: "border border-border hover:bg-accent",
  ghost: "hover:bg-accent",
  destructive: "bg-destructive hover:opacity-90",
};
const BTN_TEXT: Record<ButtonVariant, string> = {
  primary: "text-on-tone",
  secondary: "text-secondary-foreground",
  outline: "text-foreground",
  ghost: "text-foreground",
  destructive: "text-destructive-foreground",
};
/** sm = desktop row (24pt), md = 32pt, lg = touch target (44pt). */
const BTN_SIZE: Record<ButtonSize, string> = { sm: "h-6 px-2", md: "h-8 px-3", lg: "h-11 px-4" };
const BTN_TEXT_SIZE: Record<ButtonSize, TextSize> = { sm: "xs", md: "sm", lg: "base" };

export interface ButtonProps {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Key hint shown before the label, as candi's `↵ save`. */
  keyHint?: string;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function Button(props: ButtonProps) {
  const v = () => props.variant ?? "secondary";
  const s = () => props.size ?? "md";
  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled}
      busy={props.busy}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`flex-row items-center justify-center gap-1.5 ${V3_RADIUS.row} ${BTN_SIZE[s()]} ${BTN_BOX[v()]} ${props.disabled ? "opacity-50" : ""}`}
    >
      <If when={props.keyHint}>
        <Text class={`font-mono font-bold ${TEXT_SIZE[BTN_TEXT_SIZE[s()]]} ${BTN_TEXT[v()]}`}>{props.keyHint!}</Text>
      </If>
      <Text class={`font-sans font-medium ${TEXT_SIZE[BTN_TEXT_SIZE[s()]]} ${BTN_TEXT[v()]}`}>{props.label}</Text>
    </BaseButton>
  );
}

export interface IconButtonProps {
  /** An icon name (`search`, `plus`, `more` …, see Icons.tsx), or a glyph. Known Unicode
   * stand-ins (`⌕ ◧ ◫ ◨ ⋯ + ‹ ›` …) are drawn as their line icon; others stay text. */
  icon: string;
  /** Accessible name (required: the glyph alone is not one). */
  label: string;
  size?: ButtonSize;
  tone?: Tone;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

const ICON_SIZE: Record<ButtonSize, string> = { sm: "h-6 w-6", md: "h-8 w-8", lg: "h-11 w-11" };
const ICON_PT: Record<ButtonSize, number> = { sm: 15, md: 16, lg: 20 };
/** Old tones → the token a drawn icon strokes in. */
export const TONE_TOKEN = {
  ok: "status-ok",
  info: "status-info",
  warn: "status-warn",
  error: "status-error",
  review: "status-review",
  accent: "primary",
  muted: "muted-foreground",
  agent: "agent-name",
  text: "foreground",
  subtext: "subtext",
} as const satisfies Record<Tone, string>;

export function IconButton(props: IconButtonProps) {
  const s = () => props.size ?? "md";
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      selected={props.selected}
      onPress={props.onPress}
      class={`items-center justify-center rounded-sm hover:bg-accent selected:bg-accent ${ICON_SIZE[s()]} ${props.disabled ? "opacity-50" : ""}`}
    >
      {iconFor(props.icon) ? (
        <Icon testID={props.testID ? `${props.testID}-icon` : undefined} name={iconFor(props.icon)!} size={ICON_PT[s()]} color={TONE_TOKEN[props.tone ?? "text"]} />
      ) : (
        <Text class={`font-mono ${TEXT_SIZE[BTN_TEXT_SIZE[s()]]} ${TONE_TEXT[props.tone ?? "text"]}`}>{props.icon}</Text>
      )}
    </BaseButton>
  );
}

// ---------------------------------------------------------------- SegmentedControl

export interface Segment {
  id: string;
  label: string;
  /** Optional count pill. */
  badge?: string | number;
  badgeTone?: Tone;
}

export interface SegmentedControlProps {
  segments: Segment[];
  value: string;
  onChange: (id: string) => void;
  /** lg = 44pt touch height (mobile). */
  size?: "md" | "lg";
  label?: string;
  testID?: string;
}

export function SegmentedControl(props: SegmentedControlProps) {
  return (
    <Tabs
      testID={props.testID}
      accessibilityLabel={props.label ?? "Segments"}
      orientation="horizontal"
      class="flex-row rounded-sm bg-muted p-0.5"
    >
      <Each of={props.segments}>
        {(seg) => (
          <Tab
            testID={props.testID ? `${props.testID}-${seg().id}` : undefined}
            selected={props.value === seg().id}
            onPress={() => props.onChange(seg().id)}
            class={`group flex-1 flex-row items-center justify-center gap-1 rounded-sm px-3 selected:bg-background ${props.size === "lg" ? "h-11" : "h-7"}`}
          >
            <Text class={`font-mono ${TEXT_SIZE.sm} text-subtext group-selected:text-foreground`}>{seg().label}</Text>
            <If when={seg().badge !== undefined}>
              <Badge label={String(seg().badge)} tone={seg().badgeTone ?? "muted"} />
            </If>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

// ---------------------------------------------------------------- EmptyState

export interface EmptyStateProps {
  title: string;
  message?: string;
  glyph?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  testID?: string;
  children?: JSX.Element;
}

export function EmptyState(props: EmptyStateProps) {
  return (
    <View testID={props.testID} class="flex-1 items-center justify-center gap-3 p-6">
      <If when={props.glyph}>
        <Mono size="xl" tone="muted">{props.glyph!}</Mono>
      </If>
      <Text class={`font-mono ${TEXT_SIZE.xl} text-foreground text-center`}>{props.title}</Text>
      <If when={props.message}>
        <Text class={`font-mono ${TEXT_SIZE.sm} text-muted-foreground text-center`}>{props.message!}</Text>
      </If>
      <View class="flex-row gap-2">
        <If when={props.actionLabel}>
          <Button testID={props.testID ? `${props.testID}-action` : undefined} label={props.actionLabel!} variant="primary" size="lg" onPress={props.onAction} />
        </If>
        <If when={props.secondaryLabel}>
          <Button label={props.secondaryLabel!} variant="outline" size="lg" onPress={props.onSecondary} />
        </If>
      </View>
      {props.children}
    </View>
  );
}

import { Text, View } from "nsh";
import type { JSX } from "nsh";
import {
  type AgentStatus,
  type StatusVariant,
  type TaskStatus,
  type TextSize,
  type Tone,
  STATUS_TABLES,
  TASK_STATUS,
  TEXT_SIZE,
  TONE_BG,
  TONE_TEXT,
  contextTone,
} from "./tokens";

export interface MonoProps {
  children?: JSX.Element;
  size?: TextSize;
  tone?: Tone;
  bold?: boolean;
  /** Ellipsize on one line. */
  truncate?: boolean;
  class?: string;
  testID?: string;
}

/** Monospace text in the tokens.md §4 type scale (default `sm`, `text` colour). */
export function Mono(props: MonoProps) {
  return (
    <Text
      testID={props.testID}
      class={`font-mono ${TEXT_SIZE[props.size ?? "sm"]} ${TONE_TEXT[props.tone ?? "text"]} ${props.bold ? "font-bold" : ""} ${props.truncate ? "line-clamp-1" : ""} ${props.class ?? ""}`}
    >
      {props.children}
    </Text>
  );
}

export interface StatusGlyphProps {
  status: AgentStatus;
  /** Which §6 table: the one agent table (default; "chrome" is the same) or the tab badge. */
  variant?: StatusVariant;
  size?: TextSize;
  bold?: boolean;
  testID?: string;
}

/** A status glyph in its colour (never colour alone). */
export function StatusGlyph(props: StatusGlyphProps) {
  const spec = () => STATUS_TABLES[props.variant ?? "board"][props.status];
  return (
    <Text
      testID={props.testID}
      accessibilityLabel={spec().label}
      class={`font-mono ${TEXT_SIZE[props.size ?? "sm"]} ${TONE_TEXT[spec().tone]} ${props.bold || spec().bold ? "font-bold" : ""}`}
    >
      {spec().glyph}
    </Text>
  );
}

export interface StatusDotProps extends StatusGlyphProps {
  /** Show the label next to the glyph (default true). */
  showLabel?: boolean;
  label?: string;
}

/** Glyph plus label, e.g. `◐ working`. */
export function StatusDot(props: StatusDotProps) {
  const spec = () => STATUS_TABLES[props.variant ?? "board"][props.status];
  return (
    <View testID={props.testID} class="flex-row items-center gap-1">
      <StatusGlyph status={props.status} variant={props.variant} size={props.size} bold={props.bold} />
      <If when={props.showLabel !== false}>
        <Mono size={props.size ?? "sm"} tone={spec().tone}>{props.label ?? spec().label}</Mono>
      </If>
    </View>
  );
}

/** Task status glyph (board table). */
export function TaskGlyph(props: { status: TaskStatus; size?: TextSize; testID?: string }) {
  const spec = () => TASK_STATUS[props.status];
  return (
    <Text
      testID={props.testID}
      accessibilityLabel={spec().label}
      class={`font-mono ${TEXT_SIZE[props.size ?? "sm"]} ${TONE_TEXT[spec().tone]}`}
    >
      {spec().glyph}
    </Text>
  );
}

/** Board context meter: 4 segments + `NN%`, ok < 60% <= warn <= CONTEXT_WARN < error. */
export function ContextMeter(props: { used: number; testID?: string }) {
  const used = () => Math.max(0, Math.min(1, props.used));
  const filled = () => Math.round(used() * 4);
  const tone = () => contextTone(used());
  return (
    <View testID={props.testID} class="flex-row items-center gap-1" accessibilityLabel={`context ${Math.round(used() * 100)}%`}>
      <View class="flex-row gap-0.5">
        <Each of={[0, 1, 2, 3]}>
          {(i) => <View class={`h-2 w-1.5 rounded-sm ${i() < filled() ? TONE_BG[tone()] : "bg-surface1"}`} />}
        </Each>
      </View>
      <Mono size="xs" tone={tone()}>{`${Math.round(used() * 100)}%`}</Mono>
    </View>
  );
}

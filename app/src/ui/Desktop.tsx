// Native desktop chrome (Rex for Mac / herdr style, design-desktop-v2):
// toolbar, source-list sidebar items, inspector panel.
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Badge } from "./Controls";
import { Mono, StatusGlyph } from "./Mono";
import { type AgentStatus, type Tone, TEXT_SIZE } from "./tokens";

export interface ToolbarProps {
  title?: string;
  subtitle?: string;
  /** Left of the title (sidebar toggle, back). */
  leading?: JSX.Element;
  /** Right side (search / Cmd+K, inspector toggle). */
  trailing?: JSX.Element;
  testID?: string;
}

/** The window toolbar row (sits in the title bar area). */
export function Toolbar(props: ToolbarProps) {
  return (
    <View testID={props.testID ?? "toolbar"} class="h-11 flex-row items-center gap-2 border-b border-border bg-card px-3">
      {props.leading}
      <View class="flex-1 flex-col">
        <If when={props.title}>
          <Text class={`${TEXT_SIZE.sm} font-semibold text-foreground line-clamp-1`}>{props.title!}</Text>
        </If>
        <If when={props.subtitle}>
          <Text class={`${TEXT_SIZE.xs} text-muted-foreground line-clamp-1`}>{props.subtitle!}</Text>
        </If>
      </View>
      {props.trailing}
    </View>
  );
}

export interface SourceListItemProps {
  label: string;
  /** Leading glyph (⬤, ▤, ⌂) when no status is given. */
  icon?: string;
  status?: AgentStatus;
  /** Nesting depth (Machines > Projects > Agents). */
  depth?: number;
  /** Disclosure triangle: undefined = leaf. */
  expanded?: boolean;
  onToggle?: () => void;
  selected?: boolean;
  /** Trailing count pill. */
  count?: number;
  countTone?: Tone;
  unread?: boolean;
  /** Secondary line (location, last output). */
  detail?: string;
  onPress?: () => void;
  testID?: string;
}

/** A source-list row: 24pt, rounded selection, optional disclosure and count. */
export function SourceListItem(props: SourceListItemProps) {
  return (
    <BaseButton
      testID={props.testID}
      selected={props.selected}
      onPress={props.onPress}
      accessibilityLabel={props.label}
      class="group mx-2 flex-col rounded-(--radius) px-2 py-0.5 hover:bg-sidebar-accent/50 selected:bg-sidebar-accent"
      style={{ marginLeft: 8 + (props.depth ?? 0) * 12 }}
    >
      <View class="h-6 flex-row items-center gap-1.5">
        <If when={props.expanded !== undefined}>
          <BaseButton testID={props.testID ? `${props.testID}-toggle` : undefined} onPress={props.onToggle} accessibilityLabel={props.expanded ? "collapse" : "expand"}>
            <Mono size="xs" tone="muted">{props.expanded ? "▾" : "▸"}</Mono>
          </BaseButton>
        </If>
        <If when={props.status} else={<Mono tone="muted">{props.icon ?? ""}</Mono>}>
          <StatusGlyph status={props.status!} variant="board" />
        </If>
        <Text class={`flex-1 ${TEXT_SIZE.sm} text-sidebar-foreground line-clamp-1 group-selected:font-semibold`}>{props.label}</Text>
        <If when={props.unread}>
          <Mono tone="info">•</Mono>
        </If>
        <If when={props.count}>
          <Badge label={String(props.count)} tone={props.countTone ?? "muted"} variant={props.countTone ? "solid" : "tint"} />
        </If>
      </View>
      <If when={props.detail}>
        <Mono size="xs" tone="muted" truncate class="pl-5">{props.detail!}</Mono>
      </If>
    </BaseButton>
  );
}

/** A source-list group heading (`INBOX`, `MACHINES`). */
export function SourceListHeader(props: { label: string; trailing?: JSX.Element }) {
  return (
    <View class="h-7 flex-row items-end justify-between px-4 pb-1">
      <Text class={`${TEXT_SIZE.xs} font-semibold text-muted-foreground`}>{props.label.toUpperCase()}</Text>
      {props.trailing}
    </View>
  );
}

export interface InspectorField {
  label: string;
  value: string;
  tone?: Tone;
}

export interface InspectorProps {
  title: string;
  subtitle?: string;
  sections: { title: string; fields: InspectorField[] }[];
  footer?: JSX.Element;
  children?: JSX.Element;
  testID?: string;
}

/** Right-hand inspector: titled key/value sections plus an action footer. */
export function Inspector(props: InspectorProps) {
  return (
    <View testID={props.testID ?? "inspector"} class="w-72 flex-col border-l border-border bg-card">
      <View class="flex-col gap-0.5 border-b border-border p-3">
        <Text class={`${TEXT_SIZE.base} font-semibold text-foreground`}>{props.title}</Text>
        <If when={props.subtitle}>
          <Text class={`${TEXT_SIZE.xs} text-muted-foreground`}>{props.subtitle!}</Text>
        </If>
      </View>
      <View class="flex-1 flex-col gap-3 p-3">
        <Each of={props.sections}>
          {(s) => (
            <View class="flex-col gap-1">
              <Text class={`${TEXT_SIZE.xs} font-semibold text-muted-foreground`}>{s().title.toUpperCase()}</Text>
              <Each of={s().fields}>
                {(f) => (
                  <View class="flex-row gap-2">
                    <Mono size="xs" tone="muted" class="w-20">{f().label}</Mono>
                    <Mono size="xs" tone={f().tone ?? "text"} class="flex-1">{f().value}</Mono>
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
        {props.children}
      </View>
      <If when={props.footer}>
        <View class="flex-row justify-end gap-2 border-t border-border p-3">{props.footer}</View>
      </If>
    </View>
  );
}

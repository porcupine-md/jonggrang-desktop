// v3 pieces shared by the machines home and the machine/project pages: the
// drawn server icon, the 56pt agent row of an inset card, a plain section label
// and label/value rows. Built on src/ui Kit (Label, StatusIndicator …).
import type { JSX } from "nsh";
import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { HarnessIcon, Icon, Label, StatusIndicator, V3_RADIUS } from "../../ui";
import { activityLine, type AgentLine } from "./rows";

/** A drawn server (two stacked bars), muted; no font glyph. */
export function ServerIcon() {
  return (
    <View class="h-4 w-4 flex-col justify-center gap-[2px]">
      <View class="h-[6px] rounded-[2px] border-[1.5px] border-muted-foreground" />
      <View class="h-[6px] rounded-[2px] border-[1.5px] border-muted-foreground" />
    </View>
  );
}

/** Three drawn dots (a "more" button). */
export function MoreDots() {
  return (
    <View class="flex-row items-center gap-[3px]">
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
    </View>
  );
}

/** A 28pt round icon button with an accessible name. */
export function IconButton(props: { label: string; testID?: string; onPress?: () => void; children?: JSX.Element }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="h-7 w-7 items-center justify-center rounded-full hover:bg-raised"
    >
      {props.children}
    </BaseButton>
  );
}

/** An agent row (56pt): harness tile, bold name + task, activity · age, status, ›. Idle = dimmed. */
export function AgentLineRow(props: { line: AgentLine; last?: boolean; touch?: boolean; testID?: string; onPress?: () => void }) {
  const l = () => props.line;
  const idle = () => l().status === "idle";
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={`Open ${l().name}`}
      onPress={props.onPress}
      class={`${props.touch ? "min-h-14" : "min-h-12"} flex-row items-center gap-3 px-3 py-2 hover:bg-raised ${props.last ? "" : "border-b border-hairline"} ${idle() ? "opacity-60" : ""}`}
    >
      <HarnessIcon harness={l().harness} name={l().name} size={28} />
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-1.5">
          <Label tone="strong" class="font-semibold" truncate>{l().name}</Label>
          <If when={l().task}>
            <Label class="flex-1" tone="text" truncate>{l().task}</Label>
          </If>
        </View>
        {/* Activity · age: the age is its own label so a long activity truncates before it, never the age. */}
        <If when={activityLine(l())}>
          <View testID={props.testID ? `${props.testID}-activity` : undefined} class="flex-row items-center">
            <If when={l().activity}>
              <Label class="shrink" size="sm" tone="muted" truncate>{l().activity}</Label>
            </If>
            <If when={l().age}>
              <Label testID={props.testID ? `${props.testID}-age` : undefined} class={`shrink-0 ${l().activity ? "ml-1" : ""}`} size="sm" tone="muted">
                {l().activity ? `· ${l().age}` : l().age}
              </Label>
            </If>
          </View>
        </If>
      </View>
      <StatusIndicator testID={props.testID ? `${props.testID}-status` : undefined} status={l().status} showIdle={false} />
      <Icon name="chevron" tone="faint" size={14} />
    </BaseButton>
  );
}

/** A small grey section label in sentence case with an optional count ("Needs you 2") and right-side control. */
export function SectionLabel(props: { title: string; count?: number; trailing?: JSX.Element; testID?: string; children?: JSX.Element }) {
  return (
    <View testID={props.testID} class="flex-col gap-1">
      <View class="h-7 flex-row items-center gap-1.5">
        <Label testID={props.testID ? `${props.testID}-label` : undefined} size="sm" tone="muted" medium>{props.title}</Label>
        <If when={props.count !== undefined}>
          <Label testID={props.testID ? `${props.testID}-count` : undefined} size="sm" tone="faint">{String(props.count)}</Label>
        </If>
        <View class="flex-1" />
        {props.trailing}
      </View>
      {props.children}
    </View>
  );
}

/** A label/value row (host info, pairing). */
export function InfoRow(props: { label: string; value: string; mono?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class="min-h-7 flex-row items-center gap-3">
      <Label size="sm" tone="muted" class="w-24">{props.label}</Label>
      <Text class={`flex-1 line-clamp-1 text-foreground ${props.mono ? "font-mono text-[12px] leading-[16px]" : "font-sans text-[13px] leading-[18px]"}`}>{props.value}</Text>
    </View>
  );
}

/** A text link (Board / Files / Memory on the project page). */
export function TextLink(props: { label: string; testID?: string; onPress?: () => void }) {
  return (
    <BaseButton testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} class={`h-7 flex-row items-center px-1.5 ${V3_RADIUS.row} hover:bg-raised`}>
      <Label tone="blue" medium>{props.label}</Label>
    </BaseButton>
  );
}

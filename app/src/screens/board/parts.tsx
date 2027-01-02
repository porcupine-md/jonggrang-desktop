// Small pieces shared by the kanban cards and the list rows (v4 board).
import { keymap, Text, View } from "nsh";
import { Button as BaseButton, Tab, Tabs } from "nsh/base";
import { Icon, type IconName, Label, Pill, Spinner } from "../../ui";
import type { Gate } from "./kanbanModel";

/** Gate result as an icon and "gate" (never colour alone): green circle-check, red circle-x, blue spinner. */
export function GateMark(props: { gate: Gate; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={`gate ${props.gate}`} class="flex-row items-center gap-1">
      <If when={props.gate === "running"}>
        <View class="h-[14px] w-[14px] items-center justify-center">
          <Spinner testID={props.testID ? `${props.testID}-spinner` : undefined} size={11} label="" />
        </View>
      </If>
      <If when={props.gate !== "running"}>
        <Icon
          testID={props.testID ? `${props.testID}-icon` : undefined}
          name={props.gate === "pass" ? "circle-check" : "circle-x"}
          tone={props.gate === "pass" ? "green" : "red"}
          size={14}
        />
      </If>
      <Label size="sm" tone="faint">gate</Label>
    </View>
  );
}

/** The assignee's status on a card foot: a pill for needs-you / failed / blocked, the spinner while working. */
export function CardStatus(props: { state: string; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.state} class="flex-row items-center">
      <If when={props.state === "needs-you"}>
        <Pill label="Needs you" tone="amber" />
      </If>
      <If when={props.state === "failed"}>
        <Pill label="Failed" tone="red" />
      </If>
      <If when={props.state === "blocked"}>
        <View class="h-[18px] flex-row items-center rounded-[4px] bg-tone-violet-bg px-1.5">
          <Text class="font-sans text-[11px] leading-[14px] font-medium text-tone-violet">Blocked</Text>
        </View>
      </If>
      <If when={props.state === "working"}>
        <Spinner size={10} />
      </If>
    </View>
  );
}

/** A header chip (raised, h-22): optional chevron for a menu, a tinted active state, dimmed at zero. */
export function ChipButton(props: { label: string; chevron?: boolean; active?: boolean; tone?: "amber" | "blue"; dim?: boolean; onPress?: () => void; testID?: string }) {
  const box = () => (props.active ? (props.tone === "amber" ? "bg-tone-amber-bg" : "bg-primary/20") : "bg-raised hover:bg-surface1");
  const text = () => (props.active ? (props.tone === "amber" ? "text-tone-amber" : "text-tone-blue") : props.dim ? "text-faint" : "text-strong");
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      onPress={props.onPress}
      class={`h-[22px] shrink-0 flex-row items-center gap-1 rounded-[6px] px-1.5 ${box()}`}
    >
      <Text class={`font-sans text-[12px] leading-[16px] font-medium ${text()}`}>{props.label}</Text>
      <If when={props.chevron}>
        <Icon testID={props.testID ? `${props.testID}-chevron` : undefined} name="chevron-down" size={12} tone="muted" />
      </If>
    </BaseButton>
  );
}

/** Binds Esc while mounted (a focused native input keeps Escape from its own onKeyDown). */
export function EscapeKey(props: { onEscape: () => void }) {
  keymap.bind("escape", () => props.onEscape(), { when: "always" });
  return <View />;
}

/** A 22pt ghost button with one line icon (card and column ⋯). */
export function IconButton(props: { icon: IconName; label: string; active?: boolean; testID?: string }) {
  return (
    <BaseButton testID={props.testID} accessibilityLabel={props.label} selected={props.active} class="h-[22px] w-[22px] items-center justify-center rounded-[6px] hover:bg-surface1">
      <Icon name={props.icon} size={14} tone="muted" />
    </BaseButton>
  );
}

/** The Board header's Kanban | List and Ongoing | Done | All switches: a raised track, line icon + label per segment. */
export function ViewSwitch<T extends string>(props: {
  segments: { id: T; label: string; icon?: IconName; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  testID?: string;
}) {
  return (
    <Tabs testID={props.testID} accessibilityLabel={props.label} orientation="horizontal" class="h-[22px] shrink-0 flex-row rounded-[6px] bg-raised p-0.5">
      <Each of={props.segments}>
        {(seg) => (
          <Tab
            testID={props.testID ? `${props.testID}-${seg().id}` : undefined}
            accessibilityLabel={seg().label}
            selected={props.value === seg().id}
            onPress={() => props.onChange(seg().id)}
            class={`h-[18px] flex-row items-center gap-1 rounded-[4px] px-1.5 ${props.value === seg().id ? "bg-surface1" : "hover:bg-surface"}`}
          >
            <If when={seg().icon}>
              <Icon name={seg().icon!} size={12} tone={props.value === seg().id ? "strong" : "muted"} />
            </If>
            <Text class={`font-sans text-[12px] leading-[16px] font-medium ${props.value === seg().id ? "text-strong" : "text-muted-foreground"}`}>{seg().label}</Text>
            <If when={seg().count !== undefined}>
              <Text testID={props.testID ? `${props.testID}-${seg().id}-count` : undefined} class="font-sans text-[11px] leading-[16px] text-faint">{String(seg().count)}</Text>
            </If>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

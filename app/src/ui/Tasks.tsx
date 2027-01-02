// Board task rows (desktop TASKS table) and cards (mobile board / detail).
import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { JSX } from "nsh";
import { Mono, TaskGlyph } from "./Mono";
import { type TaskStatus, TASK_STATUS, TEXT_SIZE, TONE_TEXT } from "./tokens";

export interface TaskDep {
  id: string;
  status: TaskStatus;
}

export interface TaskRowProps {
  id: string;
  title: string;
  status: TaskStatus;
  assignee?: string;
  deps?: TaskDep[];
  /** Title prefix in `warn` (`lease:t3`, `⏳t2`). */
  prefix?: string;
  selected?: boolean;
  /** Show the mobile `›` disclosure. */
  chevron?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** One 24pt row: `▍ ◐ t2  title  assignee  ⤷t1`. */
export function TaskRow(props: TaskRowProps) {
  return (
    <BaseButton
      testID={props.testID}
      selected={props.selected}
      onPress={props.onPress}
      accessibilityLabel={`${props.id} ${props.title}`}
      class="h-6 flex-row items-center gap-2 pr-2 hover:bg-accent selected:bg-selection"
    >
      <View class={`h-full w-0.5 ${props.selected ? "bg-primary" : ""}`} />
      <TaskGlyph status={props.status} />
      <Mono bold>{props.id}</Mono>
      <View class="flex-1 flex-row gap-1 overflow-hidden">
        <If when={props.prefix}>
          <Mono tone="warn">{props.prefix!}</Mono>
        </If>
        <Mono truncate class="flex-1">{props.title}</Mono>
      </View>
      <Mono tone={props.assignee ? "agent" : "muted"} truncate>{props.assignee ?? "—"}</Mono>
      <If when={props.deps && props.deps.length > 0}>
        <View class="flex-row">
          <Mono tone="muted">⤷</Mono>
          <Each of={props.deps!}>
            {(d, i) => (
              <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[TASK_STATUS[d().status].tone]}`}>
                {(i() > 0 ? "," : "") + d().id}
              </Text>
            )}
          </Each>
        </View>
      </If>
      <If when={props.chevron}>
        <Mono tone="muted">›</Mono>
      </If>
    </BaseButton>
  );
}

export interface TaskCardProps {
  id: string;
  title: string;
  status: TaskStatus;
  assignee?: string;
  /** `2m ago`. */
  age?: string;
  goal?: string;
  meta?: { label: string; value: string }[];
  /** Footer actions (Approve / Reject, Retry / Cancel...). */
  footer?: JSX.Element;
  onPress?: () => void;
  testID?: string;
}

/** A detail card (`--radius-lg`, `card` surface). */
export function TaskCard(props: TaskCardProps) {
  const spec = () => TASK_STATUS[props.status];
  const body = (
    <View class="flex-col gap-2">
      <View class="flex-row items-center gap-2">
        <TaskGlyph status={props.status} size="base" />
        <Mono size="base" bold>{props.id}</Mono>
        <Mono size="base" truncate class="flex-1">{props.title}</Mono>
      </View>
      <View class="flex-row items-center gap-1">
        <Mono size="xs" tone={spec().tone}>{`${spec().glyph} ${spec().label}`}</Mono>
        <If when={props.assignee}>
          <Mono size="xs" tone="muted">·</Mono>
          <Mono size="xs" tone="agent">{props.assignee!}</Mono>
        </If>
        <If when={props.age}>
          <Mono size="xs" tone="muted">{`· ${props.age}`}</Mono>
        </If>
      </View>
      <If when={props.meta}>
        <View class="flex-col">
          <Each of={props.meta!}>
            {(m) => (
              <View class="flex-row gap-2">
                <Mono size="xs" tone="muted" class="w-16">{m().label}</Mono>
                <Mono size="xs" class="flex-1">{m().value}</Mono>
              </View>
            )}
          </Each>
        </View>
      </If>
      <If when={props.goal}>
        <Text class={`${TEXT_SIZE.sm} text-foreground`}>{props.goal!}</Text>
      </If>
      <If when={props.footer}>
        <View class="flex-row justify-end gap-2 pt-1">{props.footer}</View>
      </If>
    </View>
  );
  return (
    <View testID={props.testID} class="rounded-xl border border-border bg-card p-3">
      <If when={props.onPress} else={body}>
        <BaseButton testID={props.testID ? `${props.testID}-open` : undefined} onPress={props.onPress} accessibilityLabel={`${props.id} ${props.title}`}>
          {body}
        </BaseButton>
      </If>
    </View>
  );
}

/** The board list's status icon per task state: candi's glyph set (`jonggrang status`) in the
 * v4 §2 colours. Blocked and waiting are violet, a failed gate red, approval teal. */
export const TASK_ICON: Record<TaskStatus, { glyph: string; tone: string; label: string }> = {
  queued: { glyph: "○", tone: "text-faint", label: "queued" },
  ready: { glyph: "○", tone: "text-faint", label: "ready" },
  claimed: { glyph: "●", tone: "text-tone-blue", label: "claimed" },
  running: { glyph: "◐", tone: "text-tone-blue", label: "running" },
  approval: { glyph: "◇", tone: "text-tone-teal", label: "awaiting approval" },
  waiting: { glyph: "◔", tone: "text-tone-violet", label: "waiting" },
  blocked: { glyph: "✖", tone: "text-tone-violet", label: "blocked" },
  review: { glyph: "✖", tone: "text-tone-red", label: "gate failed" },
  done: { glyph: "✔", tone: "text-tone-green", label: "done" },
  cancelled: { glyph: "⊘", tone: "text-faint", label: "cancelled" },
};

/** A task's status as one 16pt icon with its state name as the tooltip and accessibility label. */
export function TaskStatusIcon(props: { status: TaskStatus; testID?: string }) {
  const spec = () => TASK_ICON[props.status] ?? TASK_ICON.queued;
  return (
    <View
      testID={props.testID}
      accessibilityLabel={spec().label}
      tooltip={
        <View class="rounded-sm border border-border bg-popover px-2 py-1">
          <Text class="text-[11px] leading-[14px] text-popover-foreground">{spec().label}</Text>
        </View>
      }
      class="h-4 w-4 shrink-0 items-center justify-center"
    >
      <Text testID={props.testID ? `${props.testID}-glyph` : undefined} class={`font-mono text-[12px] leading-[16px] ${spec().tone}`}>{spec().glyph}</Text>
    </View>
  );
}

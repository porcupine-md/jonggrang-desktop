// v3 pieces the board composes from the kit (design/refs/ANALYSIS.md "Adopt"):
// the task-status mark (pills / spinner, no unicode glyphs), sentence-case
// group titles, the empty state, section switcher and log dot. Inter for text,
// mono only for ids and paths.
import { Text, View } from "nsh";
import { ActionButton, Label, Pill, StatusIndicator, type TaskStatus, type Tone } from "../../ui";
import type { GroupId } from "./model";

/** Group titles as the inbox draws them ("Needs you", "Done"). */
export const GROUP_TITLE: Record<GroupId, string> = {
  approval: "Awaiting approval",
  failed: "Failed",
  running: "Running",
  ready: "Ready",
  queued: "Queued",
  done: "Done",
  cancelled: "Cancelled",
};

/** A task's status as a v3 mark: running = blue spinner, approval = amber pill,
 * review/blocked = red pill (failures only), ready = blue pill, queued = neutral pill,
 * done/cancelled a faint word. */
export function TaskMark(props: { status: TaskStatus; testID?: string }) {
  const s = () => props.status;
  return (
    <View testID={props.testID} accessibilityLabel={s()} class="flex-row items-center">
      <If when={s() === "running" || s() === "claimed" || s() === "waiting"}>
        <StatusIndicator status="working" />
      </If>
      <If when={s() === "approval"}>
        <Pill label="Approval" tone="amber" />
      </If>
      <If when={s() === "review"}>
        <Pill label="Failed" tone="red" />
      </If>
      <If when={s() === "blocked"}>
        <Pill label="Blocked" tone="red" />
      </If>
      <If when={s() === "ready"}>
        <Pill label="Ready" tone="blue" />
      </If>
      <If when={s() === "queued"}>
        <Pill label="Queued" tone="neutral" />
      </If>
      <If when={s() === "done" || s() === "cancelled"}>
        <Label size="sm" tone="faint">{s()}</Label>
      </If>
    </View>
  );
}

/** Small drawn dot colour by meaning (log lines). Red only for failures. */
export const TONE_DOT: Record<Tone, string> = {
  ok: "bg-tone-green",
  info: "bg-tone-blue",
  warn: "bg-tone-amber",
  error: "bg-tone-red",
  review: "bg-tone-amber",
  accent: "bg-tone-blue",
  agent: "bg-tone-teal",
  muted: "bg-faint",
  text: "bg-faint",
  subtext: "bg-faint",
};

/** Mono text for ids, globs and gate commands (the only mono outside terminals). */
export function Code(props: { children: string; tone?: "faint" | "muted" | "text"; truncate?: boolean; class?: string; testID?: string }) {
  const tone = () => (props.tone === "faint" ? "text-faint" : props.tone === "muted" ? "text-muted-foreground" : "text-foreground");
  return (
    <Text testID={props.testID} class={`font-mono text-[12px] leading-[16px] ${tone()} ${props.truncate ? "line-clamp-1" : ""} ${props.class ?? ""}`}>
      {props.children}
    </Text>
  );
}

export interface EmptyProps {
  title: string;
  message?: string;
  testID?: string;
}

/** v3 empty state: centred Inter title and a muted line, no glyph. */
export function Empty(props: EmptyProps) {
  return (
    <View testID={props.testID} class="flex-1 items-center justify-center gap-1 p-6">
      <Label size="lg" tone="strong" class="text-center">{props.title}</Label>
      <If when={props.message}>
        <Label tone="muted" class="text-center">{props.message!}</Label>
      </If>
    </View>
  );
}

export interface SegmentItem {
  id: string;
  label: string;
  count?: number;
}

/** The section switcher: ghost chips, the current one on a raised fill; counts muted. */
export function Segments(props: { testID: string; items: SegmentItem[]; value: string; touch?: boolean; onChange: (id: string) => void }) {
  return (
    <View testID={props.testID} accessibilityLabel="Board section" class="flex-row items-center gap-1">
      <Each of={props.items}>
        {(it) => (
          <ActionButton
            testID={`${props.testID}-${it().id}`}
            label={it().label}
            trailing={it().count !== undefined ? String(it().count) : undefined}
            kind={props.value === it().id ? "neutral" : "ghost"}
            size={props.touch ? "lg" : "sm"}
            onPress={() => props.onChange(it().id)}
          />
        )}
      </Each>
    </View>
  );
}

// What the agent workspace shows when the agent waits on the user without a
// permission box: a plain end-of-turn question gets only a slim hint above the
// composer (the message is in the transcript already; the composer replies at
// once), and Claude Code's two structured prompts get a card that sends their
// exact keys: the plan approval (ExitPlanMode) and the AskUserQuestion picker.
import { signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { NeedsInput } from "../../store";
import { questionChoices } from "../../store/agentModel";
import { ActionButton, Icon, Label } from "../../ui";
import { Markdown } from "./Transcript";

/** "waiting 12s" / "waiting 2m"; "" without a start. */
export const waitedFor = (since: number | null | undefined, now: number): string => {
  if (!since) return "";
  const s = Math.max(0, Math.round((now - since) / 1000));
  return s < 60 ? `waiting ${s}s` : `waiting ${Math.round(s / 60)}m`;
};

export interface QuestionHintProps {
  agent: string;
  needs: NeedsInput;
  since?: number | null;
  now: number;
  /** A quick reply (one of the choices the question lists). */
  onReply: (text: string) => void;
}

/** `● lead is waiting for your reply · waiting 2m`, plus quick replies when the question lists choices. */
export function QuestionHint(props: QuestionHintProps) {
  const choices = () => questionChoices(props.needs.raw_box || props.needs.question);
  return (
    <View testID="question-hint" class="gap-1.5">
      <View class="h-6 flex-row items-center gap-2 px-1">
        <View class="h-2 w-2 rounded-full bg-tone-amber" />
        <Label testID="question-hint-text" size="sm" tone="strong">{`${props.agent} is waiting for your reply`}</Label>
        <If when={waitedFor(props.since, props.now)}>
          <Label testID="question-hint-age" size="sm" tone="faint">{waitedFor(props.since, props.now)}</Label>
        </If>
      </View>
      <If when={choices().length > 0}>
        <View testID="question-hint-chips" class="flex-row flex-wrap items-center gap-1.5 px-1">
          <Each of={choices()}>
            {(c) => (
              <BaseButton
                testID={`question-chip-${c()}`}
                accessibilityLabel={`Reply “${c()}”`}
                onPress={() => props.onReply(c())}
                class="h-7 flex-row items-center rounded-full border border-hairline bg-surface px-3 hover:bg-raised">
                <Text class="text-[12.5px] leading-[16px] text-strong">{c()}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

export interface PlanCardProps {
  agent: string;
  needs: NeedsInput;
  /** The plan as the agent wrote it (markdown), when known: the last assistant message. */
  plan?: string | null;
  since?: number | null;
  now: number;
  /** Presses one option's exact key. */
  onAnswer: (key: string) => void;
  /** "No, keep planning" with feedback: its key, then the text as the next prompt. */
  onFeedback: (key: string, text: string) => void;
  /** AskUserQuestion's "Type something.": its key, then the text typed into the picker. */
  onOther: (key: string, text: string) => void;
}

const isNo = (label: string) => /^no\b/i.test(label);
const isOther = (label: string) => /^type something/i.test(label);

/** The card of a plan approval (the plan, collapsible, and its options) or an AskUserQuestion
 * (the question and its options; "Type something." takes free text). */
export function PlanCard(props: PlanCardProps) {
  const n = () => props.needs;
  const plan = () => n().prompt === "plan";
  const open = signal(true);
  const text = signal("");
  const title = () => (plan() ? `${props.agent} has a plan ready` : `${props.agent} asks you`);
  const options = () => n().options;
  const noKey = () => options().find((o) => isNo(o.label))?.key ?? null;
  const otherKey = () => options().find((o) => isOther(o.label))?.key ?? null;
  const submitText = () => {
    const t = text().trim();
    if (!t) return;
    if (plan() && noKey()) props.onFeedback(noKey()!, t);
    else if (!plan() && otherKey()) props.onOther(otherKey()!, t);
    else return;
    text.set("");
  };
  const label = (l: string) => l.replace(/\s*\(.*?\)\s*$/, "").replace(/’/g, "'");
  return (
    <View testID="plan-card" class="gap-2.5 rounded-lg border border-tone-amber bg-tone-amber-bg px-3.5 py-3">
      <View class="flex-row items-center gap-2">
        <Icon testID="plan-card-icon" name={plan() ? "file-text" : "message-square"} size={14} tone="amber" />
        <Label testID="plan-card-title" tone="strong" medium>{title()}</Label>
        <Label size="sm" tone="muted">{[n().title !== n().question ? n().title : null, waitedFor(props.since, props.now)].filter(Boolean).join(" · ")}</Label>
        <View class="flex-1" />
        <If when={plan() && props.plan}>
          <BaseButton testID="plan-card-toggle" accessibilityLabel={open() ? "Hide the plan" : "Show the plan"} onPress={() => open.set(!open())} class="flex-row items-center gap-1 rounded-[4px] px-1 hover:bg-raised">
            <Text class="text-[12px] leading-[16px] text-muted-foreground">{open() ? "Hide plan" : "Show plan"}</Text>
            <Icon name={open() ? "chevron" : "chevron-down"} size={12} tone="muted" />
          </BaseButton>
        </If>
      </View>
      <If when={plan() && props.plan && open()}>
        <View testID="plan-card-plan" class="max-h-72 overflow-hidden rounded-md bg-background px-3 py-2">
          <Markdown text={props.plan!} />
        </View>
      </If>
      <Label testID="plan-card-question" tone="strong">{n().question}</Label>
      <If when={options().length > 0} else={<Label size="sm" tone="muted">Open the Terminal tab to answer this prompt.</Label>}>
        <View testID="plan-card-options" class="flex-row flex-wrap items-center gap-2">
          <Each of={options()} key={(o) => o.key}>
            {(o) => (
              <BaseButton
                testID={`plan-card-option-${o().key}`}
                accessibilityLabel={`${label(o().label)} (${o().key})`}
                onPress={() => props.onAnswer(o().key)}
                class={`h-7 flex-row items-center gap-1.5 rounded-md px-2.5 ${o().key === options()[0].key && !isNo(o().label) ? "bg-tone-amber" : isNo(o().label) ? "bg-tone-red-bg hover:bg-tone-red/20" : "border border-hairline bg-background hover:bg-raised"}`}>
                <Text class={`text-[13px] leading-[16px] ${o().key === options()[0].key && !isNo(o().label) ? "text-on-tone" : isNo(o().label) ? "text-tone-red" : "text-strong"}`}>{label(o().label)}</Text>
                <Text class="rounded-[3px] bg-raised px-1 font-mono text-[10px] leading-[14px] text-muted-foreground">{o().key}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
      <If when={(plan() && noKey()) || (!plan() && otherKey())}>
        <View class="flex-row items-center gap-2">
          <Input
            testID="plan-card-text"
            class="h-8 flex-1 rounded-[6px] bg-background px-3 font-sans text-[13px] text-foreground"
            placeholder={plan() ? "No, keep planning: tell it what to change…" : "Something else…"}
            value={text()}
            onChange={(e) => text.set(e.value)}
            onSubmit={submitText}
          />
          <ActionButton testID="plan-card-send" label={plan() ? "Keep planning" : "Send"} kind="neutral" size="sm" disabled={!text().trim()} onPress={submitText} />
        </View>
      </If>
    </View>
  );
}

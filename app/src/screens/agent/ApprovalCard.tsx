// The approval card pinned above the composer (v4-SPEC §3.1) and the
// detected-prompt bar of the Terminal tab (§3.2). Both come from the store's
// needs-input state (parsed from the pane screen, API gap 32) and send the
// exact key the CLI expects (`approve(agent, key)` → pane_keys). Lease
// requests use the same card shape.
import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { InputOption, LeaseRequest, NeedsInput } from "../../store";
import { ActionButton, Label } from "../../ui";

/** An option as a button: short label, key hint, role. */
export interface AnswerButton {
  key: string;
  label: string;
  hint: string;
  role: "deny" | "once" | "other";
}

const isDeny = (o: InputOption) => /^no\b/i.test(o.label) || o.key.toLowerCase() === "escape" || o.key === "n";

/** The card's buttons from the prompt's options: Deny first, then the rest with the first yes last (amber). */
export function answerButtons(n: NeedsInput): AnswerButton[] {
  const deny: AnswerButton[] = [];
  const rest: AnswerButton[] = [];
  n.options.forEach((o) => {
    const escHint = /\(esc\)/i.test(o.label) || o.key.toLowerCase() === "escape";
    const hint = escHint ? "esc" : o.key;
    if (isDeny(o)) {
      deny.push({ key: escHint ? "Escape" : o.key, label: n.kind === "permission" ? "Deny" : "No", hint, role: "deny" });
      return;
    }
    rest.push({ key: o.key, label: shortLabel(o.label, n), hint, role: "other" });
  });
  if (rest.length) rest[0].role = "once";
  return [...deny, ...rest.reverse()];
}

function shortLabel(label: string, n: NeedsInput): string {
  const l = label.replace(/\s*\(.*?\)\s*$/, "").trim();
  if (n.kind !== "permission") return l;
  if (/^yes$/i.test(l)) return "Allow once";
  if (/session/i.test(l)) return "Allow for session";
  const again = /don't ask again for (\S+)/i.exec(l);
  if (again) return `Always allow ${again[1]}`;
  if (/don't ask again|always/i.test(l)) return "Always allow";
  return l;
}

const KeyHint = (props: { text: string; tone?: string }) => (
  <Text class={`rounded-[3px] px-1 font-mono text-[10px] leading-[14px] ${props.tone ?? "bg-raised text-muted-foreground"}`}>{props.text}</Text>
);

function AnswerButtons(props: { buttons: AnswerButton[]; onAnswer: (key: string) => void; prefix: string; size?: "sm" | "md" }) {
  return (
    <View class="flex-row items-center gap-2">
      <Each of={props.buttons}>
        {(b) => (
          <BaseButton
            testID={`${props.prefix}-${b().role === "deny" ? "deny" : b().hint}`}
            accessibilityLabel={`${b().label} (${b().hint})`}
            onPress={() => props.onAnswer(b().key)}
            class={`flex-row items-center gap-1.5 rounded-md px-2.5 ${props.size === "sm" ? "h-6" : "h-7"} ${
              b().role === "deny" ? "bg-tone-red-bg" : b().role === "once" ? "bg-tone-amber" : "bg-raised hover:bg-surface1"
            }`}>
            <Text class={`text-[13px] leading-[16px] ${b().role === "deny" ? "text-tone-red" : b().role === "once" ? "text-on-tone" : "text-strong"}`}>{b().label}</Text>
            <KeyHint text={b().hint} tone={b().role === "once" ? "bg-on-tone/20 text-on-tone" : undefined} />
          </BaseButton>
        )}
      </Each>
    </View>
  );
}

export interface ApprovalCardProps {
  agent: string;
  needs: NeedsInput;
  /** When the app first saw it (epoch ms), for "waiting 1m". */
  since?: number | null;
  now: number;
  onAnswer: (key: string) => void;
}

const waited = (since: number | null | undefined, now: number): string => {
  if (!since) return "";
  const s = Math.max(0, Math.round((now - since) / 1000));
  return s < 60 ? `waiting ${s}s` : `waiting ${Math.round(s / 60)}m`;
};

/** `<agent> wants to run a command`: the command, its reason, Raw prompt, the answer buttons. */
export function ApprovalCard(props: ApprovalCardProps) {
  const raw = signal(false);
  const n = () => props.needs;
  const title = () =>
    n().kind === "permission" ? `${props.agent} wants to run a command` : n().kind === "yes_no" ? `${props.agent} asks` : `${props.agent} asks you`;
  const body = () => n().command ?? n().question;
  return (
    <View testID="approval-card" class="gap-2.5 rounded-lg border border-tone-amber bg-tone-amber-bg px-3.5 py-3">
      <View class="flex-row items-center gap-2">
        <Text class="text-[13px] leading-[16px] text-tone-amber">⚠</Text>
        <Label testID="approval-title" tone="strong" medium>{title()}</Label>
        <Label size="sm" tone="muted">{[n().title, waited(props.since, props.now)].filter(Boolean).join(" · ")}</Label>
        <View class="flex-1" />
        <BaseButton testID="approval-raw-toggle" accessibilityLabel="Raw prompt" onPress={() => raw.set(!raw())} class="rounded-[4px] px-1 hover:bg-raised">
          <Text class="text-[12px] leading-[16px] text-muted-foreground">{raw() ? "Raw prompt ⌃" : "Raw prompt ⌄"}</Text>
        </BaseButton>
      </View>
      <View class="gap-1 rounded-md bg-background px-3 py-2">
        <Text testID="approval-command" class="font-mono text-[13px] leading-[19px] text-strong">{n().kind === "permission" && n().command ? `$ ${n().command}` : body()}</Text>
        <If when={n().reason || (n().kind === "permission" && n().question)}>
          <Label size="sm" tone="muted">{n().reason ?? n().question}</Label>
        </If>
      </View>
      <If when={raw()}>
        <View testID="approval-raw" class="rounded-md bg-background px-3 py-2">
          <Text class="font-mono text-[12px] leading-[17px] text-muted-foreground">{n().raw_box}</Text>
        </View>
      </If>
      <View class="flex-row items-center justify-end">
        <AnswerButtons buttons={answerButtons(n())} onAnswer={props.onAnswer} prefix="approval" />
      </View>
    </View>
  );
}

/** The Terminal tab's bar: "Permission prompt detected in the terminal · keys go to the pane". */
export function PromptBar(props: { needs: NeedsInput; onAnswer: (key: string) => void }) {
  const buttons = () =>
    answerButtons(props.needs).map((b) => (props.needs.kind === "permission" ? { ...b, label: b.role === "deny" ? "No" : b.role === "once" ? "Yes" : b.label } : b));
  return (
    <View testID="prompt-bar" class="h-10 flex-row items-center gap-2 rounded-lg border border-tone-amber bg-tone-amber-bg px-3">
      <Text class="text-[12px] leading-[16px] text-tone-amber">▣</Text>
      <Label size="sm" tone="strong" medium>{props.needs.kind === "permission" ? "Permission prompt detected in the terminal" : "Prompt detected in the terminal"}</Label>
      <Label size="sm" tone="muted" class="flex-1">keys go to the pane</Label>
      <AnswerButtons buttons={buttons()} onAnswer={props.onAnswer} prefix="prompt-bar" size="sm" />
    </View>
  );
}

export interface LeaseRequestCardProps {
  req: LeaseRequest;
  canAct: boolean;
  onRelease: (commit: boolean) => void;
  onKeep: () => void;
}

/** `<from> asks for <glob>`: the reason, Release / Release + commit / Keep. */
export function LeaseRequestCard(props: LeaseRequestCardProps) {
  const r = () => props.req;
  return (
    <View testID="lease-request" class="gap-1.5 rounded-lg bg-surface px-3 py-2.5">
      <View class="flex-row items-center gap-1.5">
        <Label size="sm" tone="strong" medium>{r().from}</Label>
        <Label size="sm" tone="muted">asks for</Label>
      </View>
      <Text class="font-mono text-[12.5px] leading-[17px] text-strong">{r().glob}</Text>
      <If when={r().reason}>
        <Label size="sm" tone="muted">{`“${r().reason}”`}</Label>
      </If>
      <If when={props.canAct}>
        <View class="flex-row items-center gap-1">
          <ActionButton testID="lease-release" label="Release" kind="ghost" size="sm" onPress={() => props.onRelease(false)} />
          <ActionButton testID="lease-release-commit" label="Release + commit" kind="ghost" size="sm" onPress={() => props.onRelease(true)} />
          <ActionButton testID="lease-keep" label="Keep" kind="ghost" size="sm" onPress={props.onKeep} />
        </View>
      </If>
    </View>
  );
}

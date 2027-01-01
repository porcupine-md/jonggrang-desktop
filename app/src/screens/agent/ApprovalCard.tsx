// The approval card pinned above the composer (v4-SPEC §3.1) and the
// detected-prompt bar of the Terminal tab (§3.2). Both come from the store's
// needs-input state (parsed from the pane screen, API gap 32) and send the
// exact key the CLI expects (`approve(agent, key)` → pane_keys). Lease
// requests use the same card shape.
import { type KeyEvent, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { InputOption, LeaseRequest, NeedsInput } from "../../store";
import { isTrustPrompt } from "../../store/agentModel";
import { ActionButton, HarnessIcon, Icon, Label } from "../../ui";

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
  n.options.forEach((o, i) => {
    const escHint = /\(esc\)/i.test(o.label) || o.key.toLowerCase() === "escape";
    // A cursor list's answer is several keys ("down enter"): its cap is the row number.
    const hint = escHint ? "esc" : o.key.includes(" ") || o.key === "enter" ? String(i + 1) : o.key;
    if (isDeny(o)) {
      deny.push({ key: escHint ? "Escape" : o.key, label: isTrustPrompt(n) ? "Exit" : n.kind === "permission" ? "Deny" : "No", hint, role: "deny" });
      return;
    }
    rest.push({ key: o.key, label: shortLabel(o.label, n), hint, role: "other" });
  });
  if (rest.length) rest[0].role = "once";
  return [...deny, ...rest.reverse()];
}

export function shortLabel(label: string, n: NeedsInput): string {
  // Claude writes "don’t" with a curly apostrophe and adds " · auto mode handles …" explanations.
  const l = label.replace(/\s*\(.*?\)\s*$/, "").replace(/’/g, "'").split(" · ")[0].trim();
  // v6 F3: the trust card reads "Trust this folder / Exit".
  if (isTrustPrompt(n) && /^yes\b/i.test(l)) return "Trust this folder";
  if (n.kind !== "permission") return l;
  if (/^yes$/i.test(l)) return "Allow once";
  if (/session/i.test(l)) return "Allow for session";
  const again = /don't ask again for:?\s+(.+?)(?:\s+commands)?(?:\s+in\s.*)?$/i.exec(l);
  if (again) return `Always allow ${again[1].length > 28 ? `${again[1].slice(0, 27)}…` : again[1]}`;
  if (/don't ask again|always/i.test(l)) return "Always allow";
  const mode = /^yes, and (switch to .+ mode)$/i.exec(l);
  if (mode) return mode[1][0].toUpperCase() + mode[1].slice(1);
  return l;
}

const KeyHint = (props: { text: string; tone?: string }) => (
  <Text class={`rounded-[3px] px-1 font-mono text-[10px] leading-[14px] ${props.tone ?? "bg-raised text-muted-foreground"}`}>{props.text}</Text>
);

/** An MCP tool as the bridge names it ("jonggrang · task_done"): shown without a `$`. */
export const isMcpCommand = (c: string | null | undefined): boolean => !!c && /^\S+ · \S+$/.test(c);

/** The command line of the card: `$ cmd` for a shell command, the tool name for an MCP tool. */
export function commandLine(n: NeedsInput): string {
  if (n.kind === "permission" && n.command) return isMcpCommand(n.command) ? n.command : `$ ${n.command}`;
  return n.command ?? n.question;
}

/** v5 §1.3 button looks: Deny red on red-bg, "Always …" ghost, the others outlined, Allow once amber. */
export type AnswerStyle = "deny" | "ghost" | "outline" | "primary";
export const answerStyle = (b: AnswerButton): AnswerStyle =>
  b.role === "deny" ? "deny" : b.role === "once" ? "primary" : /^always\b/i.test(b.label) ? "ghost" : "outline";

const STYLE_BOX: Record<AnswerStyle, string> = {
  deny: "bg-tone-red-bg hover:bg-tone-red/20",
  ghost: "hover:bg-raised",
  outline: "border border-hairline bg-background hover:bg-raised",
  primary: "bg-tone-amber",
};
const STYLE_TEXT: Record<AnswerStyle, string> = { deny: "text-tone-red", ghost: "text-strong", outline: "text-strong", primary: "text-on-tone" };

function AnswerButtonView(props: { b: AnswerButton; onAnswer: (key: string) => void; prefix: string; size?: "sm" | "md" }) {
  const st = () => answerStyle(props.b);
  return (
    <BaseButton
      testID={`${props.prefix}-${props.b.role === "deny" ? "deny" : props.b.hint}`}
      accessibilityLabel={`${props.b.label} (${props.b.hint})`}
      onPress={() => props.onAnswer(props.b.key)}
      class={`flex-row items-center gap-1.5 rounded-md px-2.5 ${props.size === "sm" ? "h-6" : "h-7"} ${STYLE_BOX[st()]}`}>
      <Text class={`text-[13px] leading-[16px] ${STYLE_TEXT[st()]}`}>{props.b.label}</Text>
      <KeyHint text={props.b.hint} tone={st() === "primary" ? "bg-on-tone/20 text-on-tone" : undefined} />
    </BaseButton>
  );
}

/** Deny on the left, a spacer, then the other answers (the amber one last). */
function AnswerButtons(props: { buttons: AnswerButton[]; onAnswer: (key: string) => void; prefix: string; size?: "sm" | "md"; spread?: boolean }) {
  const deny = () => props.buttons.filter((b) => b.role === "deny");
  const rest = () => props.buttons.filter((b) => b.role !== "deny");
  return (
    <View class={`flex-row items-center gap-2 ${props.spread ? "flex-1" : ""}`}>
      <Each of={deny()}>{(b) => <AnswerButtonView b={b()} onAnswer={props.onAnswer} prefix={props.prefix} size={props.size} />}</Each>
      <If when={props.spread}>
        <View class="flex-1" />
      </If>
      <Each of={rest()}>{(b) => <AnswerButtonView b={b()} onAnswer={props.onAnswer} prefix={props.prefix} size={props.size} />}</Each>
    </View>
  );
}

/** The key a focused card answers for a pressed digit (1/2/3 pick that option; esc denies), else null. */
export function answerKeyFor(buttons: AnswerButton[], key: string): string | null {
  if (key === "Escape") return buttons.find((b) => b.role === "deny")?.key ?? null;
  if (/^[1-9]$/.test(key)) return buttons.find((b) => b.key === key || b.hint === key)?.key ?? null;
  return null;
}

export interface ApprovalCardProps {
  agent: string;
  needs: NeedsInput;
  /** When the app first saw it (epoch ms), for "waiting 1m". */
  since?: number | null;
  now: number;
  /** The pane's working directory, appended to the reason ("· cwd ~/code/app"). */
  cwd?: string | null;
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
    isTrustPrompt(n())
      ? `${props.agent} asks to trust this folder`
      : n().kind === "permission"
        ? `${props.agent} wants to ${isMcpCommand(n().command) ? "use a tool" : "run a command"}`
        : n().kind === "yes_no"
          ? `${props.agent} asks`
          : `${props.agent} asks you`;
  const reason = () => [n().reason ?? (n().kind === "permission" ? n().question : null), props.cwd ? `cwd ${props.cwd}` : null].filter(Boolean).join(" · ");
  const onKeyDown = (e: KeyEvent) => {
    if (e.modifiers.platform || e.modifiers.control || e.modifiers.alt) return;
    // esc bubbles to the panel, which denies already: the card takes only the digits.
    if (e.key === "Escape") return;
    const k = answerKeyFor(answerButtons(n()), e.key);
    if (k) props.onAnswer(k);
  };
  return (
    <View
      testID="approval-card"
      focusable
      accessibilityLabel={title()}
      onKeyDown={onKeyDown}
      class="gap-2.5 rounded-lg border border-tone-amber bg-tone-amber-bg px-3.5 py-3 focus:border-primary">
      <View class="flex-row items-center gap-2">
        <Icon testID="approval-icon" name="shield-alert" size={14} tone="amber" />
        <Label testID="approval-title" tone="strong" medium>{title()}</Label>
        <Label size="sm" tone="muted">{[n().title, waited(props.since, props.now)].filter(Boolean).join(" · ")}</Label>
        <View class="flex-1" />
        <BaseButton testID="approval-raw-toggle" accessibilityLabel="Raw prompt" onPress={() => raw.set(!raw())} class="flex-row items-center gap-1 rounded-[4px] px-1 hover:bg-raised">
          <Text class="text-[12px] leading-[16px] text-muted-foreground">Raw prompt</Text>
          <Icon name={raw() ? "chevron" : "chevron-down"} size={12} tone="muted" />
        </BaseButton>
      </View>
      <View class="gap-1 rounded-md bg-background px-3 py-2">
        <Text testID="approval-command" class="font-mono text-[13px] leading-[19px] text-strong">{commandLine(n())}</Text>
        <If when={reason()}>
          <Label testID="approval-reason" size="sm" tone="muted">{reason()}</Label>
        </If>
      </View>
      <If when={raw()}>
        <View testID="approval-raw" class="rounded-md bg-background px-3 py-2">
          <Text class="font-mono text-[12px] leading-[17px] text-muted-foreground">{n().raw_box}</Text>
        </View>
      </If>
      <View class="flex-row items-center">
        <AnswerButtons buttons={answerButtons(n())} onAnswer={props.onAnswer} prefix="approval" spread />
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
      <Icon testID="prompt-bar-icon" name="scan" size={14} tone="amber" />
      <Label size="sm" tone="strong" medium>{props.needs.kind === "permission" ? "Permission prompt detected in the terminal" : "Prompt detected in the terminal"}</Label>
      <Label size="sm" tone="muted" class="flex-1">keys go to the pane</Label>
      <AnswerButtons buttons={buttons()} onAnswer={props.onAnswer} prefix="prompt-bar" size="sm" />
    </View>
  );
}

/** The board banner's text: "2 agents wait for a trust prompt" (null when none waits). */
export function trustBannerText(agents: readonly string[]): string | null {
  if (agents.length === 0) return null;
  return agents.length === 1 ? `${agents[0]} waits for a trust prompt` : `${agents.length} agents wait for a trust prompt`;
}

export interface TrustAllBannerProps {
  /** The agents on the trust dialog (`store.trustWaiting()` names). */
  agents: readonly string[];
  canAct: boolean;
  /** `store.trustAll()`: each agent gets its own dialog's trust key. */
  onTrustAll: () => void;
}

/** v6 F3: "N agents wait for a trust prompt · Trust all" (the board mounts it above its lanes). */
export function TrustAllBanner(props: TrustAllBannerProps) {
  return (
    <If when={trustBannerText(props.agents)}>
      <View testID="trust-banner" class="h-10 flex-row items-center gap-2 rounded-lg border border-tone-amber bg-tone-amber-bg px-3">
        <Icon testID="trust-banner-icon" name="shield-alert" size={14} tone="amber" />
        <Label testID="trust-banner-text" size="sm" tone="strong" medium>{trustBannerText(props.agents)!}</Label>
        <Label size="sm" tone="muted" truncate class="flex-1">{props.agents.join(", ")}</Label>
        <If when={props.canAct}>
          <ActionButton testID="trust-all" label={props.agents.length === 1 ? "Trust" : "Trust all"} kind="attention" size="sm" onPress={props.onTrustAll} />
        </If>
      </View>
    </If>
  );
}

export interface LeaseRequestCardProps {
  req: LeaseRequest;
  canAct: boolean;
  /** The asking agent's harness (claude, pi …): its avatar; none when unknown. */
  harness?: string | null;
  /** Now (epoch ms), for the request's age on the right ("2m"). */
  now?: number;
  onRelease: (commit: boolean) => void;
  onKeep: () => void;
}

/** A short age: "12s", "2m", "3h", "2d"; "" when `at` is unknown. */
export function shortAge(at: number | null | undefined, now: number): string {
  if (!at) return "";
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}

/** `<avatar> <from> asks for … <age>`, the glob, the reason, Release / Release + commit / Keep. */
export function LeaseRequestCard(props: LeaseRequestCardProps) {
  const r = () => props.req;
  return (
    <View testID="lease-request" class="gap-1.5 rounded-lg bg-surface px-3 py-2.5">
      <View class="flex-row items-center gap-1.5">
        <If when={props.harness}>
          <HarnessIcon testID="lease-request-harness" harness={props.harness!} name={r().from} size={16} />
        </If>
        <Label size="sm" tone="strong" medium>{r().from}</Label>
        <Label class="flex-1" size="sm" tone="muted">asks for</Label>
        <If when={shortAge(r().at, props.now ?? Date.now())}>
          <Label testID="lease-request-age" size="sm" tone="faint">{shortAge(r().at, props.now ?? Date.now())}</Label>
        </If>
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

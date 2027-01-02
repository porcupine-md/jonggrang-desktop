// The approval card pinned above the composer (v4-SPEC §3.1) and the
// detected-prompt bar of the Terminal tab (§3.2). Both come from the store's
// needs-input state (parsed from the pane screen, API gap 32) and send the
// exact key the CLI expects (`approve(agent, key)` → pane_keys). Lease
// requests use the same card shape.
import { effect, keymap, signal, Text, untracked, View, type ViewRef } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { LeaseRequest, NeedsInput } from "../../store";
import { isTrustPrompt } from "../../store/agentModel";
import { ActionButton, HarnessIcon, Icon, Label } from "../../ui";
import { setAutoAllow } from "../inbox/autoAllow";
import { answerButtons, jonggrangAllowKey, commandLine, isJonggrangToolPrompt, isReadingPrompt, promptDetail, promptVerb, type AnswerButton } from "./model";

export { answerButtons, commandLine, isMcpCommand, shortLabel, type AnswerButton } from "./model";

const KeyHint = (props: { text: string; tone?: string }) => (
  <Text class={`rounded-[3px] px-1 font-mono text-[10px] leading-[14px] ${props.tone ?? "bg-raised text-muted-foreground"}`}>{props.text}</Text>
);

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

/**
 * One answer button. Deny and the amber Allow once never shrink; the choices between them (long
 * "Yes, and don't ask again for …" labels) shrink to one truncated line with the full label as the
 * tooltip, so the row never wraps (v6-inbox-polish: Allow once fell onto its own line at 1440).
 * The Inbox card draws the same button (`testID` names its own test ids).
 */
export function AnswerButtonView(props: { b: AnswerButton; onAnswer: (key: string) => void; prefix?: string; testID?: string; size?: "sm" | "md"; style?: AnswerStyle }) {
  const st = () => props.style ?? answerStyle(props.b);
  const fixed = () => st() === "deny" || st() === "primary";
  return (
    <BaseButton
      testID={props.testID ?? `${props.prefix}-${props.b.role === "deny" ? "deny" : props.b.hint}`}
      accessibilityLabel={`${props.b.label} (${props.b.hint})${props.b.allows ? `: ${props.b.allows.join(", ")}` : ""}`}
      tooltip={
        fixed() ? undefined : (
          <View class="rounded-sm border border-border bg-popover px-2 py-1">
            <Text class="text-[11px] leading-[14px] text-popover-foreground">{props.b.label}</Text>
          </View>
        )
      }
      onPress={() => props.onAnswer(props.b.key)}
      class={`${fixed() ? "shrink-0" : "min-w-0 shrink"} flex-row items-center gap-1.5 rounded-md px-2.5 ${props.size === "sm" ? "h-6" : "h-7"} ${STYLE_BOX[st()]}`}>
      <Text class={`${fixed() ? "" : "min-w-0 shrink"} line-clamp-1 text-[13px] leading-[16px] ${STYLE_TEXT[st()]}`}>{props.b.label}</Text>
      <KeyHint text={props.b.hint} tone={st() === "primary" ? "bg-on-tone/20 text-on-tone" : undefined} />
    </BaseButton>
  );
}

/**
 * A button row's identity: the answer it sends. The buttons are rebuilt whenever the prompt is
 * re-derived (the host's keys first, "Reading prompt…", then the screen's labels, the transcript's
 * command): kept by identity, each rebuild made new button nodes, and a click whose press landed
 * on the old node and its release on the new one did nothing (e2e: "Allow once" needed a second
 * click in 2 of ~5 runs). Kept by this key, the node stays and only its label changes.
 */
export const answerRowKey = (b: AnswerButton): string => `${b.role === "deny" ? "deny" : "answer"}:${b.key}`;

/** The order the row draws the non-deny answers: the amber Allow once last, at the row's right
 * edge, so the choices the screen adds later ("Always allow …") never move it under the pointer. */
export function answerRowOrder(buttons: AnswerButton[]): AnswerButton[] {
  const rest = buttons.filter((b) => b.role !== "deny");
  return [...rest.filter((b) => b.role !== "once"), ...rest.filter((b) => b.role === "once")];
}

/** Deny on the left, a spacer, then the other answers (the amber one last). */
function AnswerButtons(props: { buttons: AnswerButton[]; onAnswer: (key: string) => void; prefix: string; size?: "sm" | "md"; spread?: boolean }) {
  const deny = () => props.buttons.filter((b) => b.role === "deny");
  const rest = () => answerRowOrder(props.buttons);
  return (
    <View class={`min-w-0 flex-row items-center gap-2 ${props.spread ? "flex-1" : ""}`}>
      <Each of={deny()} key={answerRowKey}>{(b) => <AnswerButtonView b={b()} onAnswer={props.onAnswer} prefix={props.prefix} size={props.size} />}</Each>
      <If when={props.spread}>
        <View class="flex-1" />
      </If>
      <Each of={rest()} key={answerRowKey}>{(b) => <AnswerButtonView b={b()} onAnswer={props.onAnswer} prefix={props.prefix} size={props.size} />}</Each>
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
  /**
   * BB-03: the card's panel has the focus: 1-9 and esc answer while no text input has the focus
   * (the composer keeps its digits), and the card takes the keyboard focus as it appears (its
   * focus border shows) unless `keepFocus` says an input has it.
   */
  active?: boolean;
  /** An input (the composer) has the focus: don't take it from it. */
  keepFocus?: () => boolean;
}

/** The "waiting Ns" clock's step (BB-23): every second for the first minute, then every 15 s. */
export const waitTick = (since: number | null | undefined, now: number): number => (since && now - since < 60_000 ? 1000 : 15000);

const waited = (since: number | null | undefined, now: number): string => {
  if (!since) return "";
  const s = Math.max(0, Math.round((now - since) / 1000));
  return s < 60 ? `waiting ${s}s` : `waiting ${Math.round(s / 60)}m`;
};

/** Lines of an MCP tool's arguments shown on the card (a link_send message runs on). */
const DETAIL_LINES = 6;
const detailText = (d: string): string => {
  const lines = d.split("\n");
  return lines.length > DETAIL_LINES ? `${lines.slice(0, DETAIL_LINES).join("\n")}\n…` : d;
};

/** "Always allow adds: printf *, wc *" when the button's label can't name all of it. */
export function allowNote(buttons: AnswerButton[]): string | null {
  const b = buttons.find((x) => x.allows?.length);
  if (!b?.allows) return null;
  const all = b.allows.join(", ");
  return b.allows.length > 1 || !b.label.includes(all) ? `Always allow adds: ${all}` : null;
}

/**
 * The card's reason (BB-22): the agent's description and the harness's warning, each its own
 * sentence and line ("Make count.sh executable\nQuoted text in this command …"), then "cwd …".
 * The host may hand them over joined by a space: Claude's warnings start a new line too.
 */
export function reasonText(detail: string | null | undefined, cwd?: string | null): string {
  const lines = (detail ?? "")
    .split(/\n|\s+(?=(?:Quoted text|Command contains|This command (?:contains|uses|may)|Compound commands?)\b)/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out = lines.join("\n");
  return [out || null, cwd ? `cwd ${cwd}` : null].filter(Boolean).join(lines.length > 1 ? "\n" : " · ");
}

/** `<agent> wants to message lead`: the command, its detail, Raw prompt, the answer buttons; a
 * jonggrang tool also offers "Always allow jonggrang tools for this team" (v6 F7). */
export function ApprovalCard(props: ApprovalCardProps) {
  const raw = signal(false);
  const n = () => props.needs;
  const title = () => `${props.agent} ${promptVerb(n())}`;
  const reason = () => reasonText(promptDetail(n()), props.cwd);
  const buttons = () => answerButtons(n());
  let ref: ViewRef | undefined;
  // BB-03: one answer per prompt. A second press (key repeat, a key and a click, two handlers)
  // would type a second key into the next stacked prompt or the CLI's input. Reset when the
  // host hands over another prompt.
  let answered = false;
  effect(() => {
    void props.needs;
    answered = false;
  });
  const answerOnce = (key: string) => {
    if (answered) return;
    answered = true;
    props.onAnswer(key);
  };
  // BB-03: digits and esc at the window level while this card's panel is focused: the only key
  // path (no onKeyDown on the card: it doesn't consume keys, so a focused card would answer twice;
  // the panel leaves Esc to the card while it shows). Focus the card when it appears so it draws
  // the focus border, unless the composer has the focus.
  effect(() => {
    if (!props.active) return;
    const offs = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "escape"].map((k) =>
      keymap.bind(
        k,
        () => {
          const a = answerKeyFor(buttons(), k === "escape" ? "Escape" : k);
          if (a) answerOnce(a);
        },
        { when: "notEditing" },
      ),
    );
    untracked(() => {
      if (!props.keepFocus?.()) queueMicrotask(() => ref?.focus());
    });
    return () => offs.forEach((off) => off());
  });
  const allowTeam = () => {
    setAutoAllow(true);
    const k = jonggrangAllowKey(n());
    if (k) answerOnce(k);
  };
  return (
    <View
      testID="approval-card"
      ref={(r) => (ref = r)}
      focusable
      onPress={() => ref?.focus()}
      accessibilityLabel={title()}
      class="gap-2.5 rounded-lg border border-tone-amber bg-tone-amber-bg px-3.5 py-3 focus:border-primary">
      <View class="flex-row items-center gap-2">
        <Icon testID="approval-icon" name="shield-alert" size={14} tone="amber" />
        <Label testID="approval-title" tone="strong" medium truncate>{title()}</Label>
        <Label size="sm" tone="muted">{[isReadingPrompt(n()) ? "" : n().title, waited(props.since, props.now)].filter(Boolean).join(" · ")}</Label>
        <View class="flex-1" />
        <BaseButton testID="approval-raw-toggle" accessibilityLabel="Raw prompt" onPress={() => raw.set(!raw())} class="flex-row items-center gap-1 rounded-[4px] px-1 hover:bg-raised">
          <Text class="text-[12px] leading-[16px] text-muted-foreground">Raw prompt</Text>
          <Icon name={raw() ? "chevron" : "chevron-down"} size={12} tone="muted" />
        </BaseButton>
      </View>
      <View class="gap-1 rounded-md bg-background px-3 py-2">
        <Text testID="approval-command" class={`font-mono text-[13px] leading-[19px] ${isReadingPrompt(n()) ? "text-muted-foreground" : "text-strong"}`}>{commandLine(n())}</Text>
        <If when={reason()}>
          <Label testID="approval-reason" size="sm" tone="muted">{detailText(reason())}</Label>
        </If>
        <If when={allowNote(buttons())}>
          <Label testID="approval-allow-note" size="sm" tone="faint">{allowNote(buttons())!}</Label>
        </If>
      </View>
      <If when={raw()}>
        <View testID="approval-raw" class="rounded-md bg-background px-3 py-2">
          <Text class="font-mono text-[12px] leading-[17px] text-muted-foreground">{n().raw_box}</Text>
        </View>
      </If>
      <View class="flex-row items-center">
        <AnswerButtons buttons={buttons()} onAnswer={answerOnce} prefix="approval" spread />
      </View>
      <If when={isJonggrangToolPrompt(n())}>
        <View class="flex-row items-center gap-2">
          <BaseButton testID="approval-allow-jonggrang" accessibilityLabel="Always allow jonggrang tools for this team" onPress={allowTeam} class="flex-row items-center gap-1 rounded-[4px] px-1 hover:bg-raised">
            <Icon name="check" size={12} tone="muted" />
            <Text class="text-[12px] leading-[16px] text-muted-foreground">Always allow jonggrang tools for this team</Text>
          </BaseButton>
          <Label size="sm" tone="faint" truncate class="flex-1">tasks, leases, messages, memory · shell commands and edits still ask</Label>
        </View>
      </If>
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

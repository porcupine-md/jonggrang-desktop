// The queued chip and the composer (v4-SPEC §3.1, §3.2). Enter sends, or
// queues while the agent is busy (one chip per agent, held by the store, lost
// on quit: API gap 33); Shift+Enter is a newline; Cmd/Ctrl+Enter types the
// text straight into the terminal (pane_send). `@` opens a file picker and
// inserts `@path` (shown as blue mono chips), `/` lists the harness's slash
// commands (typed into the pane). Stop (esc) shows while the agent is busy.
// The toolbar has the model and the context meter; autonomy and attachments
// have no operator call yet and are not drawn.
import { effect, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { QueuedPrompt } from "../../store";
import { ActionButton, errorText, Label } from "../../ui";
import { insertMention, contextMeter, mentionQuery, mentionsOf, SLASH_COMMANDS, slashQuery } from "./model";

export interface QueuedChipProps {
  agent: string;
  queued: QueuedPrompt;
  canAct: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onSendNow: () => void;
}

export function QueuedChip(props: QueuedChipProps) {
  return (
    <View class="gap-1">
      <View testID="queued-chip" class="h-9 flex-row items-center gap-2 rounded-lg border border-hairline bg-surface px-3">
        <Text class="rounded-[4px] bg-primary/20 px-1.5 text-[11px] leading-[16px] text-tone-blue">Queued</Text>
        <Label testID="queued-text" class="flex-1" tone="text" truncate>{`“${props.queued.text}”`}</Label>
        <Label size="sm" tone="faint">{`sends when ${props.agent} is free${props.queued.volatile ? " · lost if the app quits" : ""}`}</Label>
        <If when={props.canAct}>
          <ActionButton testID="queued-edit" label="Edit" kind="ghost" size="sm" onPress={props.onEdit} />
          <ActionButton testID="queued-remove" label="Remove" kind="ghost" size="sm" onPress={props.onRemove} />
          <ActionButton testID="queued-send" label="Send now" kind="neutral" size="sm" onPress={props.onSendNow} />
        </If>
      </View>
      {/* A failed send is never silent: the reason under the chip, the text still queued. */}
      <If when={props.queued.error}>
        <Label testID="queued-error" size="sm" tone="red">{`✖ Not sent: ${props.queued.error ?? ""}`}</Label>
      </If>
    </View>
  );
}

export interface ComposerProps {
  agent: string;
  harness: string;
  /** The agent is busy: Stop shows, Enter queues. */
  busy: boolean;
  /** The Terminal tab: the placeholder names ⌘⏎. */
  terminal?: boolean;
  /** A split pane's one-line composer. */
  mini?: boolean;
  model?: string | null;
  /** 0..1 of the context window. */
  contextUsed?: number | null;
  /** Tokens used, when the host reports them. */
  tokens?: number | null;
  /** A draft to edit (the queued chip's Edit). */
  draft?: () => string | null;
  onDraftTaken?: () => void;
  send: (text: string) => Promise<"sent" | "queued">;
  typeToTerminal: (text: string) => Promise<void>;
  stop: () => void;
  /** Files under a directory for the `@` picker. */
  files?: (dir: string) => Promise<string[]>;
}

export function Composer(props: ComposerProps) {
  const draft = signal("");
  const sending = signal(false);
  const error = signal<string | null>(null);
  const picks = signal<string[]>([]);
  let cmdEnter = false;

  effect(() => {
    const d = props.draft?.();
    if (d != null) {
      draft.set(d);
      props.onDraftTaken?.();
    }
  });

  // `@query`: files of the query's directory whose name starts with the rest.
  effect(() => {
    const q = mentionQuery(draft());
    if (q == null || !props.files) {
      picks.set([]);
      return;
    }
    const slash = q.lastIndexOf("/");
    const dir = slash >= 0 ? q.slice(0, slash) : "";
    const rest = q.slice(slash + 1).toLowerCase();
    props
      .files(dir)
      .then((list) => {
        if (mentionQuery(draft()) === q) picks.set(list.filter((p) => p.split("/").pop()!.toLowerCase().startsWith(rest)).slice(0, 8));
      })
      .catch(() => picks.set([]));
  });

  const slash = () => {
    const q = slashQuery(draft());
    return q == null ? [] : (SLASH_COMMANDS[props.harness] ?? SLASH_COMMANDS.claude).filter((c) => c.startsWith(`/${q}`));
  };

  const run = async (fn: () => Promise<unknown>) => {
    if (sending()) return;
    sending.set(true);
    error.set(null);
    try {
      await fn();
      draft.set("");
    } catch (e) {
      error.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };
  /** ⏎: a slash command goes into the pane; anything else is sent or queued. */
  const submit = () => {
    const t = draft().trim();
    if (!t) return;
    if (cmdEnter) {
      cmdEnter = false;
      return void run(() => props.typeToTerminal(t));
    }
    if (/^\/\S+$/.test(t)) return void run(() => props.typeToTerminal(t));
    void run(() => props.send(t));
  };
  const typeNow = () => {
    const t = draft().trim();
    if (t) void run(() => props.typeToTerminal(t));
  };

  const meter = () => contextMeter(props.contextUsed, props.tokens);
  const placeholder = () =>
    props.terminal
      ? `Message ${props.agent}…  Enter queues while busy · ⌘⏎ types straight into the terminal`
      : `Message ${props.agent}…`;

  return (
    <View testID="composer" class="gap-1.5">
      <If when={picks().length > 0 || slash().length > 0}>
        <View testID="composer-picker" class="gap-0.5 rounded-lg border border-border bg-popover p-1">
          <Each of={picks().length ? picks() : slash()}>
            {(p) => (
              <BaseButton
                testID={`composer-pick-${p()}`}
                accessibilityLabel={p()}
                onPress={() => draft.set(picks().length ? insertMention(draft(), p()) : `${p()} `)}
                class="h-7 flex-row items-center rounded-md px-2 hover:bg-raised">
                <Text class="font-mono text-[12.5px] leading-[16px] text-popover-foreground">{p()}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
      <View class={`rounded-xl border border-border bg-surface ${props.mini ? "flex-row items-center gap-2 px-3 py-1.5" : "gap-2 px-3.5 pb-2.5 pt-3"}`}>
        <If when={mentionsOf(draft()).length > 0 && !props.mini}>
          <View testID="composer-chips" class="flex-row flex-wrap gap-1">
            <Each of={mentionsOf(draft())}>
              {(m) => <Text class="rounded-[4px] bg-primary/20 px-1.5 font-mono text-[12px] leading-[18px] text-tone-blue">{`@${m()}`}</Text>}
            </Each>
          </View>
        </If>
        <Input
          testID="composer-input"
          multiline
          submitBehavior="submit"
          class={`${props.mini ? "flex-1" : "min-h-[22px]"} text-[14px] leading-[20px] text-foreground`}
          placeholder={placeholder()}
          value={draft()}
          onChange={(e) => draft.set(e.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.modifiers.platform || e.modifiers.control)) cmdEnter = true;
          }}
          onSubmit={submit}
        />
        <View class="flex-row items-center gap-2">
          <If when={!props.mini}>
            <Text class="text-[13px] leading-[16px] text-muted-foreground">@</Text>
            <If when={props.model}>
              <Label testID="composer-model" size="sm" tone="muted">{props.model ?? ""}</Label>
            </If>
            <View class="flex-1" />
            <If when={meter()}>
              <View
                testID="composer-context"
                accessibilityLabel={meter()?.tip ?? meter()?.label ?? ""}
                tooltip={meter()?.tip ? <MeterTip text={meter()!.tip!} /> : undefined}
                class="flex-row items-center gap-2"
              >
                <View class="h-1 w-14 overflow-hidden rounded-full bg-raised">
                  <View class="h-1 bg-muted-foreground" style={{ width: `${Math.round((meter()?.fill ?? 0) * 100)}%` }} />
                </View>
                <Label testID="composer-context-label" size="sm" tone="faint">{meter()?.label ?? ""}</Label>
              </View>
            </If>
          </If>
          <If when={props.terminal && draft().trim()}>
            <ActionButton testID="composer-type" label="Type" trailing="⌘⏎" kind="ghost" size="sm" onPress={typeNow} />
          </If>
          <If when={props.busy}>
            <ActionButton testID="composer-stop" label="Stop" trailing="esc" kind="neutral" size="sm" onPress={props.stop} />
          </If>
          <ActionButton
            testID="composer-send"
            label={props.busy ? "Queue" : "Send"}
            trailing="⏎"
            kind="primary"
            size="sm"
            busy={sending()}
            disabled={!draft().trim()}
            onPress={submit}
          />
        </View>
      </View>
      <If when={error()}>
        <Label testID="composer-error" size="sm" tone="red">{`✖ ${error()}`}</Label>
      </If>
    </View>
  );
}

/** The meter's tooltip past 100 %: the host's raw numbers. */
function MeterTip(props: { text: string }) {
  return (
    <View class="rounded-sm border border-border bg-popover px-2 py-1">
      <Text class="font-mono text-[11px] leading-[14px] text-popover-foreground">{props.text}</Text>
    </View>
  );
}

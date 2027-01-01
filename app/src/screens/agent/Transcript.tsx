// The Conversation (v4-SPEC §3.1, 01-agent-workspace.png): the store's
// transcript, bottom-anchored. Dividers for claim / lease events, user prompts
// as right-hand bubbles, assistant text, one-line tool cards (Diff ↗ on Edit
// and Write, failed Bash red and expanded), agent message cards (teal bar).
// When the parser finds nothing but raw text there is a "Live terminal"
// notice with a link to the Terminal tab. TranscriptItemView is reused by the
// task drawer's Conversation tab.
import { effect, Scroll, type ScrollRef, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { TranscriptItem } from "../../store";
import { Label } from "../../ui";
import { type Density, onlyRaw, type Shown, shownItems, toolMeta, toolVerb, type ToolItem, type ToolKind } from "./model";

export interface TranscriptItemProps {
  /** One shown item (from `shownItems`), or a raw transcript item (drawn at normal density). */
  item: Shown | TranscriptItem;
  /** The agent whose transcript this is (message cards: `agent → to`). */
  agent?: string;
  /** Edit / Write "Diff ↗": opens the task's changes at that file. */
  onDiff?: (path: string) => void;
}

const asShown = (x: Shown | TranscriptItem): Shown | null =>
  "kind" in x ? x : (shownItems([x], "normal")[0] ?? null);

/** One transcript item as the Conversation draws it. */
export function TranscriptItemView(props: TranscriptItemProps) {
  const s = asShown(props.item);
  if (!s) return <View />;
  switch (s.kind) {
    case "divider":
      return (
        <View testID="tx-divider" class="flex-row items-center justify-center py-1">
          <Text class="text-[12px] leading-[16px] text-faint">{s.text}</Text>
        </View>
      );
    case "user":
      return (
        <View testID="tx-user" class="flex-row justify-end">
          <View class="max-w-[85%] rounded-lg bg-raised px-3.5 py-2.5 gap-1">
            <Text class="text-[11px] leading-[14px] text-muted-foreground">You</Text>
            <Text class="text-[14px] leading-[20px] text-strong">{s.text}</Text>
          </View>
        </View>
      );
    case "system":
      return (
        <View testID="tx-system" class="flex-row overflow-hidden rounded-md border border-hairline bg-surface">
          <View class="w-[3px] bg-tone-blue" />
          <View class="flex-1 gap-1 px-3 py-2">
            <View class="flex-row items-center gap-1.5">
              <Label size="sm" tone="strong" medium>jonggrang</Label>
              <Label size="sm" tone="faint">·</Label>
              <Label testID="tx-system-title" size="sm" tone="muted">{s.title}</Label>
            </View>
            <If when={s.text}>
              <Text class="text-[13px] leading-[19px] text-muted-foreground line-clamp-6">{s.text}</Text>
            </If>
          </View>
        </View>
      );
    case "assistant":
      return (
        <View testID="tx-assistant">
          <Text class="text-[14px] leading-[21px] text-foreground">{s.text}</Text>
        </View>
      );
    case "raw":
      return (
        <View testID="tx-raw" class="rounded-md bg-surface px-3 py-2">
          <Text class="font-mono text-[12px] leading-[17px] text-muted-foreground">{s.text.replace(/\s+$/, "")}</Text>
        </View>
      );
    case "status":
      return (
        <View testID="tx-status" class="flex-row items-center gap-2 py-1">
          <Text class="text-[13px] leading-[16px] text-tone-blue">◐</Text>
          <Text class="text-[12px] leading-[16px] text-muted-foreground">
            {["Working", s.item.elapsed, s.item.tokens].filter(Boolean).join(" · ")}
          </Text>
          <Text class="rounded-[3px] bg-raised px-1 font-mono text-[10px] leading-[14px] text-muted-foreground">esc</Text>
          <Text class="text-[12px] leading-[16px] text-faint">to stop</Text>
        </View>
      );
    case "tool":
      return s.tool === "message" ? (
        <MessageCard item={s.item} agent={props.agent} />
      ) : (
        <ToolCard item={s.item} tool={s.tool} failed={s.failed} expanded={s.expanded} onDiff={props.onDiff} />
      );
  }
}

const TOOL_GLYPH: Record<ToolKind, string> = { divider: "·", message: "✉", edit: "✎", bash: "$", tool: "▤" };

function ToolCard(props: { item: ToolItem; tool: ToolKind; failed: boolean; expanded: boolean; onDiff?: (path: string) => void }) {
  const t = props.item;
  const meta = toolMeta(t);
  const tail = t.output.slice(-6);
  const red = props.failed;
  return (
    <View
      testID={red ? "tx-tool-failed" : "tx-tool"}
      class={`rounded-md border ${red ? "border-tone-red bg-tone-red-bg" : "border-hairline bg-surface"}`}>
      <View class="h-[34px] flex-row items-center gap-2 px-3">
        <Text class="text-[11px] leading-[14px] text-faint">{props.expanded ? "⌄" : "›"}</Text>
        <Text class={`font-mono text-[12px] leading-[16px] ${red ? "text-tone-red" : "text-muted-foreground"}`}>{TOOL_GLYPH[props.tool]}</Text>
        <Text class={`text-[13px] leading-[18px] font-semibold ${red ? "text-tone-red" : "text-strong"}`}>{toolVerb(t)}</Text>
        <Text testID="tx-tool-target" class="flex-1 font-mono text-[12.5px] leading-[18px] text-foreground line-clamp-1">
          {t.target ?? ""}
        </Text>
        <If when={meta}>
          <Text class={`font-mono text-[12px] leading-[16px] ${red ? "text-tone-red" : "text-muted-foreground"}`}>{meta}</Text>
        </If>
        <If when={props.tool === "edit" && t.target && props.onDiff}>
          <BaseButton
            testID="tx-diff"
            accessibilityLabel={`Diff ${t.target}`}
            onPress={() => props.onDiff?.(t.target!)}
            class="rounded-[4px] px-1 hover:bg-raised">
            <Text class="text-[12px] leading-[16px] text-tone-blue">Diff ↗</Text>
          </BaseButton>
        </If>
      </View>
      <If when={props.expanded && tail.length > 0}>
        <View testID="tx-tool-output" class="px-3 pb-2.5 pl-8">
          <Text class={`font-mono text-[12px] leading-[18px] ${red ? "text-tone-red" : "text-muted-foreground"}`}>{tail.join("\n")}</Text>
        </View>
      </If>
    </View>
  );
}

/** link_send as a card: teal bar, `agent → to`, the text. */
function MessageCard(props: { item: ToolItem; agent?: string }) {
  const t = props.item;
  const to = /to[=:]\s*"?([\w@*-]+)/.exec(t.target ?? "")?.[1] ?? t.target ?? "";
  const body = /message[=:]\s*"?([\s\S]*?)"?$/.exec(t.target ?? "")?.[1] ?? t.output.join("\n");
  return (
    <View testID="tx-message" class="flex-row overflow-hidden rounded-md border border-hairline bg-surface">
      <View class="w-[3px] bg-tone-teal" />
      <View class="flex-1 gap-1 px-3 py-2">
        <View class="flex-row items-center gap-1.5">
          <Text class="text-[12px] leading-[16px] text-tone-teal">✉</Text>
          <Label size="sm" tone="strong" medium>{props.agent ?? "agent"}</Label>
          <Label size="sm" tone="faint">→</Label>
          <Label size="sm" tone="strong" medium>{to}</Label>
          <Label size="sm" tone="faint">message</Label>
        </View>
        <Text class="text-[13px] leading-[19px] text-foreground">{body}</Text>
      </View>
    </View>
  );
}

export interface TranscriptListProps {
  items: TranscriptItem[];
  density?: Density;
  agent?: string;
  onDiff?: (path: string) => void;
  /** The "Live terminal" notice's link (no notice link when unset). */
  onOpenTerminal?: () => void;
  testID?: string;
}

/** The whole Conversation: bottom-anchored, scrolled to the end as it grows. */
export function TranscriptList(props: TranscriptListProps) {
  let scroll: ScrollRef | undefined;
  const shown = () => shownItems(props.items, props.density ?? "normal");
  effect(() => {
    shown().length;
    queueMicrotask(() => scroll?.scrollToEnd({ animated: false }));
  });
  return (
    <Scroll testID={props.testID ?? "conversation"} ref={(r) => (scroll = r)} class="flex-1" contentClass="flex-grow justify-end gap-3 px-6 py-4">
      <If when={onlyRaw(props.items)}>
        <View testID="live-terminal-notice" class="flex-row items-center gap-2 rounded-md border border-hairline bg-surface px-3 py-2">
          <Text class="text-[12px] leading-[16px] text-tone-blue">▣</Text>
          <Label size="sm" tone="muted" class="flex-1">Live terminal: this agent's output has no structured transcript.</Label>
          <If when={props.onOpenTerminal}>
            <BaseButton testID="live-terminal-link" accessibilityLabel="Open the Terminal tab" onPress={() => props.onOpenTerminal?.()} class="rounded-[4px] px-1 hover:bg-raised">
              <Text class="text-[12px] leading-[16px] text-tone-blue">Open Terminal ↗</Text>
            </BaseButton>
          </If>
        </View>
      </If>
      <If when={props.items.length === 0}>
        <Label testID="conversation-empty" size="sm" tone="faint" class="self-center">Nothing in this agent's scrollback yet.</Label>
      </If>
      <Each of={shown()}>{(s) => <TranscriptItemView item={s()} agent={props.agent} onDiff={props.onDiff} />}</Each>
    </Scroll>
  );
}

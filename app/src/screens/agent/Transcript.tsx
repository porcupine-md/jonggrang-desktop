// The Conversation (v4-SPEC §3.1, 01-agent-workspace.png): the store's
// transcript, bottom-anchored. Dividers for claim / lease events, user prompts
// as right-hand bubbles, assistant text, one-line tool cards (Diff ↗ on Edit
// and Write, failed Bash red and expanded), agent message cards (teal bar).
// When the parser finds nothing but raw text there is a "Live terminal"
// notice with a link to the Terminal tab. v5 §1.2: line icons, tool cards
// toggle their output tail on click, coloured +/−, Claude Code's "Called …"
// rows as one compact card, raw blocks capped at RAW_CAP lines. TranscriptItemView is reused by the
// task drawer's Conversation tab.
import { computed, effect, Scroll, type ScrollEvent, type ScrollRef, signal, Storage, Text, untracked, View, type ViewRef } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { TranscriptItem } from "../../store";
import { Icon, Label, Spinner } from "../../ui";
import {
  type Density,
  atScrollEnd,
  leftEnd,
  rowKey,
  isExpanded,
  onlyRaw,
  RAW_CAP,
  type Shown,
  shownItems,
  toggleExpanded,
  toolIcon,
  toolMetaParts,
  toolVerb,
  type ToolItem,
  type ToolKind,
} from "./model";
import { hasMarkdown } from "./markdown";
import { Markdown } from "./MarkdownView";

export { Markdown };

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
          <Text class="shrink text-center text-[12px] leading-[16px] text-faint">{s.text}</Text>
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
      if (s.compact) return <SystemLine item={s.item} from={s.from ?? "jonggrang"} title={s.title} text={s.text} />;
      return (
        <View testID="tx-system" class="flex-row overflow-hidden rounded-md border border-hairline bg-surface">
          <View class="w-[3px] bg-tone-blue" />
          <View class="flex-1 gap-1 px-3 py-2">
            <View class="flex-row items-center gap-1.5">
              <Label testID="tx-system-from" size="sm" tone="strong" medium>{s.from ?? "jonggrang"}</Label>
              <Label size="sm" tone="faint">·</Label>
              <Label testID="tx-system-title" size="sm" tone="muted">{s.title}</Label>
            </View>
            <If when={s.text}>
              <Text class="text-[13px] leading-[19px] text-muted-foreground line-clamp-6">{s.text}</Text>
            </If>
          </View>
        </View>
      );
    case "command":
      // A harness slash command as one compact system row: `/model opus → Set model to Opus 5.5 …`.
      return (
        <View testID="tx-command" accessibilityLabel={s.output ? `${s.command} → ${s.output}` : s.command} class="flex-row items-center gap-2 px-1 py-0.5">
          <Icon name="square-terminal" size={13} tone={s.failed ? "red" : "faint"} />
          <Text testID="tx-command-name" class="font-mono text-[12.5px] leading-[17px] text-muted-foreground">{s.command}</Text>
          <If when={s.output}>
            <Text class="text-[12px] leading-[16px] text-faint">→</Text>
            <Text testID="tx-command-output" class={`flex-1 text-[12.5px] leading-[17px] line-clamp-1 ${s.failed ? "text-tone-red" : "text-faint"}`}>
              {s.output}
            </Text>
          </If>
        </View>
      );
    case "assistant":
      return (
        <View testID="tx-assistant">
          <If when={hasMarkdown(s.text)} else={<Text class="text-[14px] leading-[21px] text-foreground">{s.text}</Text>}>
            <Markdown text={s.text} />
          </If>
        </View>
      );
    case "raw":
      return <RawBlock item={s.item} text={s.text} />;
    case "status":
      return (
        <View testID="tx-status" class="flex-row items-center gap-2 py-1">
          <Spinner testID="tx-status-spinner" size={12} label="" />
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

/** A prompt the board typed (kickoff, a nudge: v6 F10): one small line `jonggrang · kickoff` and
 * the text's first line, collapsed; a click shows the whole text. */
function SystemLine(props: { item: TranscriptItem; from: string; title: string; text: string }) {
  const open = () => isExpanded(props.item, false);
  const first = () => props.text.split("\n").find((l) => l.trim())?.trim() ?? "";
  return (
    <View testID="tx-system-line" class="gap-1">
      <BaseButton
        testID="tx-system-line-row"
        accessibilityLabel={`${props.from} · ${props.title}`}
        selected={open()}
        onPress={() => toggleExpanded(props.item, false)}
        class="flex-row items-center gap-1.5 self-stretch rounded-[4px] px-1 py-0.5 hover:bg-raised/40">
        <Icon name={open() ? "chevron-down" : "chevron"} size={11} tone="faint" />
        <Text testID="tx-system-line-title" class="text-[12px] leading-[16px] text-muted-foreground">{`${props.from} · ${props.title}`}</Text>
        <If when={!open()}>
          <Text testID="tx-system-line-preview" class="flex-1 text-[12px] leading-[16px] text-faint line-clamp-1">{first()}</Text>
        </If>
      </BaseButton>
      <If when={open()}>
        <Text testID="tx-system-line-text" class="pl-5 text-[12.5px] leading-[18px] text-muted-foreground">{props.text}</Text>
      </If>
    </View>
  );
}

const META_TONE = { muted: "text-muted-foreground", green: "text-tone-green", red: "text-tone-red" } as const;

/** A raw block: capped at RAW_CAP lines with a "Show all N lines" toggle. */
function RawBlock(props: { item: TranscriptItem; text: string }) {
  const lines = () => props.text.replace(/\s+$/, "").split("\n");
  const long = () => lines().length > RAW_CAP;
  const open = () => isExpanded(props.item, false);
  return (
    <View testID="tx-raw" class="gap-1 rounded-md bg-surface px-3 py-2">
      <Text class="font-mono text-[12px] leading-[17px] text-muted-foreground">{long() && !open() ? lines().slice(0, RAW_CAP).join("\n") : lines().join("\n")}</Text>
      <If when={long()}>
        <BaseButton
          testID="tx-raw-toggle"
          accessibilityLabel={open() ? "Show less" : `Show all ${lines().length} lines`}
          onPress={() => toggleExpanded(props.item, false)}
          class="self-start rounded-[4px] px-1 hover:bg-raised">
          <Text class="text-[12px] leading-[16px] text-tone-blue">{open() ? "Show less" : `Show all ${lines().length} lines`}</Text>
        </BaseButton>
      </If>
    </View>
  );
}

function ToolCard(props: { item: ToolItem; tool: ToolKind; failed: boolean; expanded: boolean; onDiff?: (path: string) => void }) {
  const t = props.item;
  const meta = toolMetaParts(t);
  const tail = t.output.slice(-6);
  const red = props.failed;
  const open = () => isExpanded(t, props.expanded);
  return (
    <View
      testID={red ? "tx-tool-failed" : "tx-tool"}
      class={`rounded-md border ${red ? "border-tone-red bg-tone-red-bg" : "border-hairline bg-surface"}`}>
      <View class="h-[34px] flex-row items-center gap-2 pr-3">
        <BaseButton
          testID="tx-tool-row"
          accessibilityLabel={`${toolVerb(t)} ${t.target ?? ""}`.trim()}
          selected={open()}
          onPress={() => toggleExpanded(t, props.expanded)}
          class="h-[34px] flex-1 flex-row items-center gap-2 rounded-md pl-3 hover:bg-raised/40">
          <Icon testID="tx-tool-chevron" name={open() ? "chevron-down" : "chevron"} size={12} tone="faint" />
          <Icon testID="tx-tool-icon" label={toolIcon(t)} name={toolIcon(t)} size={14} tone={red ? "red" : "muted"} />
          <Text class={`text-[13px] leading-[18px] font-semibold ${red ? "text-tone-red" : "text-strong"}`}>{toolVerb(t)}</Text>
          <Text testID="tx-tool-target" class="flex-1 font-mono text-[12.5px] leading-[18px] text-foreground line-clamp-1">
            {t.target ?? ""}
          </Text>
          <If when={meta.length > 0}>
            <View testID="tx-tool-meta" class="flex-row items-center">
              <Each of={meta}>
                {(m) => <Text class={`font-mono text-[12px] leading-[16px] ${red ? "text-tone-red" : META_TONE[m().tone]}`}>{m().text}</Text>}
              </Each>
            </View>
          </If>
      </BaseButton>
        <If when={props.tool === "edit" && t.target && props.onDiff}>
          <BaseButton
            testID="tx-diff"
            accessibilityLabel={`Diff ${t.target}`}
            onPress={() => props.onDiff?.(t.target!)}
            class="flex-row items-center gap-0.5 rounded-[4px] px-1 hover:bg-raised">
            <Text class="text-[12px] leading-[16px] text-tone-blue">Diff</Text>
            <Icon name="arrow-up-right" size={12} tone="blue" />
          </BaseButton>
        </If>
      </View>
      <If when={open() && tail.length > 0}>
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
  // The screen parser's target reads `to: "x", message: "…"`; a 0.50 host's is the message's first line.
  const to = /\bto[=:]\s*"?([\w@*-]+)/.exec(t.target ?? "")?.[1] ?? null;
  const body = /message[=:]\s*"?([\s\S]*?)"?$/.exec(t.target ?? "")?.[1] ?? (to ? null : t.target) ?? t.output.join("\n");
  return (
    <View testID="tx-message" class="flex-row overflow-hidden rounded-md border border-hairline bg-surface">
      <View class="w-[3px] bg-tone-teal" />
      <View class="flex-1 gap-1 px-3 py-2">
        <View class="flex-row items-center gap-1.5">
          <Icon testID="tx-message-icon" name="mail" size={14} tone="teal" />
          <Label size="sm" tone="strong" medium>{props.agent ?? "agent"}</Label>
          <If when={to}>
            <Label size="sm" tone="faint">→</Label>
            <Label testID="tx-message-to" size="sm" tone="strong" medium>{to ?? ""}</Label>
          </If>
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
  /** The line shown when there are no items (default: nothing in the scrollback yet). */
  emptyText?: string;
  testID?: string;
}

/**
 * The whole Conversation: bottom-anchored. It scrolls to the end once when it first has items
 * (and again when the agent changes), then follows the content's end only while the user is at
 * the bottom: reading older output is never pulled down, and opening an agent does not jump twice.
 *
 * send-scroll-jump: rows are kept by a content key (rowKey), so an update (a send, a state change,
 * a refetch that rebuilds the items) never re-makes the rows above it; only the user scrolling up
 * leaves the end (content that grows or is clamped does not); scrolled up, new items show a
 * "new messages ↓" chip. Following the end: every change of the shown rows reveals the end marker
 * in the same turn (`reveal` applies once this turn's changes are laid out, so the frame that
 * shows a new row is already at the end; scrollToEnd from onLayout came one frame late: the real
 * host showed a frame 70–630 pt above the end on each send and reply); onLayout of the content
 * still follows as a backstop (text that wraps anew, an image that loads), and so does onLayout of
 * the viewport (a queued chip or a growing composer shrinks it).
 */
/** Storage key: "1" logs every Conversation scroll event as a `[jg-scroll]` console line (offset,
 * content and viewport height; a real-host run sets it before launch to record each frame). */
export const SCROLL_TRACE_KEY = "jonggrang.scrollTrace";
let traceOn = false;
let traceRead = false;
const tracing = () => {
  if (!traceRead) {
    traceRead = true;
    void Promise.resolve(Storage.getItem(SCROLL_TRACE_KEY)).then((v) => (traceOn = v === "1"), () => undefined);
  }
  return traceOn;
};

export function TranscriptList(props: TranscriptListProps) {
  let scroll: ScrollRef | undefined;
  let endMark: ViewRef | undefined;
  /** The user is at the content's end (within STICK_SLACK): the view follows the end. */
  let atEnd = true;
  /** The last scroll event's offset and content height (to tell the user's scrolls from clamps). */
  let lastY = 0;
  let lastH = 0;
  /** It has scrolled to the end for this agent already. */
  let placed = false;
  let placedFor: string | undefined;
  /** Items arrived while the user was scrolled up. */
  const unseen = signal(false);
  /** The row count last seen (the chip shows for new rows, not for a row that changed). */
  let seen = 0;
  const shown = computed(() => shownItems(props.items, props.density ?? "normal"));
  const toEnd = () => scroll?.scrollToEnd({ animated: false });
  effect(() => {
    const rows = shown();
    const n = rows.length;
    const agent = props.agent;
    untracked(() => {
      if (agent !== placedFor) {
        placedFor = agent;
        placed = false;
        atEnd = true;
        unseen.set(false);
      }
      if (n === 0) return;
      if (placed && !atEnd) {
        if (n > seen) unseen.set(true);
        seen = n;
        return;
      }
      seen = n;
      if (placed) return endMark?.reveal({ vertical: "end", animated: false });
      placed = true;
      toEnd();
      queueMicrotask(toEnd);
    });
  });
  const onScroll = (e: ScrollEvent) => {
    const y = e.offset.y;
    const h = e.contentSize.height;
    if (tracing()) console.log(`[jg-scroll] ${Date.now()} ${props.agent ?? "-"} y=${y.toFixed(1)} h=${h.toFixed(1)} vh=${e.size.height.toFixed(1)} n=${shown().length}`);
    if (atScrollEnd(e)) {
      atEnd = true;
      if (unseen()) unseen.set(false);
    } else if (leftEnd({ y: lastY, h: lastH }, { y, h })) atEnd = false;
    lastY = y;
    lastH = h;
  };
  return (
    <View class="flex-1">
      <Scroll
        testID={props.testID ?? "conversation"}
        ref={(r) => (scroll = r)}
        onScroll={onScroll}
        onLayout={() => placed && atEnd && toEnd()}
        scrollEventThrottle={50}
        class="flex-1"
        contentClass="justify-end px-6 pt-4">
        <View class="gap-3" onLayout={() => placed && atEnd && toEnd()}>
          <If when={onlyRaw(props.items)}>
            <View testID="live-terminal-notice" class="flex-row items-center gap-2 rounded-md border border-hairline bg-surface px-3 py-2">
              <Icon name="square-terminal" size={14} tone="blue" />
              <Label size="sm" tone="muted" class="flex-1">Live terminal: this agent's output has no structured transcript.</Label>
              <If when={props.onOpenTerminal}>
                <BaseButton testID="live-terminal-link" accessibilityLabel="Open the Terminal tab" onPress={() => props.onOpenTerminal?.()} class="rounded-[4px] px-1 hover:bg-raised">
                  <Text class="text-[12px] leading-[16px] text-tone-blue">Open Terminal ↗</Text>
                </BaseButton>
              </If>
            </View>
          </If>
          <If when={props.items.length === 0}>
            <Label testID="conversation-empty" size="sm" tone="faint" class="self-center">{props.emptyText ?? "Nothing in this agent's scrollback yet."}</Label>
          </If>
          <Each of={shown()} key={rowKey}>{(s) => <TranscriptItemView item={s()} agent={props.agent} onDiff={props.onDiff} />}</Each>
        </View>
        <View class="h-4" />
        {/* The content's very end (after the bottom padding): the follow reveals it. */}
        <View testID="conversation-end" ref={(r) => (endMark = r)} class="h-px -mt-px" />
      </Scroll>
      <If when={unseen()}>
        <View class="absolute bottom-3 left-0 right-0 items-center">
          <BaseButton
            testID="conversation-new"
            accessibilityLabel="New messages: scroll to the end"
            onPress={() => {
              atEnd = true;
              unseen.set(false);
              toEnd();
            }}
            class="flex-row items-center gap-1 rounded-full border border-hairline bg-raised px-3 h-7 hover:bg-surface">
            <Text class="text-[12.5px] leading-[16px] text-strong">New messages ↓</Text>
          </BaseButton>
        </View>
      </If>
    </View>
  );
}

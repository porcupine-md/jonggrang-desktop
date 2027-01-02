// Mobile agent screen (v3, design/previews/v3/mobile-02 / mobile-03): ‹ back,
// a centred title (task) with "agent · project · machine" and page dots you
// swipe between the panes of the host tab, a pane-grid button; the full-bleed
// terminal; a prompt field with a round send button; the key capsule (esc ctrl
// alt tab ⇧tab ^C) with keyboard / compose buttons. A pending confirm shows an
// amber capsule banner under the header (bell, "agent · task needs you", age)
// and a bottom sheet (grab handle, the command and its description, Yes, run
// it / Always allow / No) whose backdrop stops below the header. Plain lines
// soft-wrap to the phone's width; box rows stay whole and scroll sideways.
// Display controls and agent actions are in the title's menu.
import { cleanup, Clipboard, computed, effect, signal, Text, View } from "nsh";
import { Button as BaseButton, Input, type TerminalRef } from "nsh/base";
import type { Store } from "../../store";
import {
  ActionButton,
  Banner,
  CardSheet,
  ConfirmDialog,
  type ConfirmSpec,
  errorText,
  Icon,
  InsetCard,
  type KeyCapItem,
  KeyCapsule,
  Label,
  Menu,
  type MenuEntry,
  Pill,
  RoundButton,
  StatusIndicator,
  v3Status,
} from "../../ui";
import type { NavItem, ShellApi } from "../types";
import type { PaneController } from "./controller";
import { agentOf, askAge, confirmAsk, lastLine, paneLabel, paneStatus, stopSpec } from "./model";
import { PaneIcon } from "./PaneIcons";
import { createPaneTools, PaneView } from "./PaneView";

export interface LivePaneProps {
  store: Store;
  shell: ShellApi;
  item: NavItem;
  c: PaneController;
}

/** A horizontal drag past this many points switches panes. */
export const SWIPE_MIN = 48;

/** The capsule's keys (v3 order); ctrl and alt are sticky modifiers. */
export const LIVE_KEYS: KeyCapItem[] = [
  { id: "esc", label: "esc" },
  { id: "ctrl", label: "ctrl" },
  { id: "alt", label: "alt" },
  { id: "tab", label: "tab" },
  { id: "shift+tab", label: "⇧tab" },
  { id: "ctrl+c", label: "^C" },
];
const MODIFIERS = ["ctrl", "alt"];

const ACTIONS: MenuEntry[] = [
  { id: "restart", label: "Restart agent" },
  { id: "stop", label: "Stop agent…", destructive: true },
  { id: "zoom", label: "Zoom on host", separator: true },
  { id: "task", label: "Open task" },
  { id: "copy", label: "Copy screen" },
];

export function LivePane(props: LivePaneProps) {
  const c = props.c;
  // Draws the pane: the controller's feed streams (or polls) while this page is mounted.
  cleanup(c.attach());
  const composeOpen = signal(false);
  const mapOpen = signal(false);
  const draft = signal("");
  const line = signal("");
  const sending = signal(false);
  const sendError = signal<string | null>(null);
  const confirm = signal<ConfirmSpec | null>(null);
  /** Armed sticky modifiers. */
  const mods = signal<string[]>([]);
  /** The question whose sheet the user closed (the banner opens it again). */
  const dismissed = signal<string | null>(null);
  const tools = createPaneTools();
  let term: TerminalRef | null = null;

  const canAct = () => props.store.canAct() && !!c.pane();
  const asking = () => !!c.confirm() && canAct();
  const sheetOpen = () => asking() && dismissed() !== c.question();
  const project = () => c.pane()?.project ?? (props.item.kind === "agent" ? props.item.project : null);
  const machine = () => (props.item.kind === "agent" ? props.item.machine : null) ?? props.store.conn().machine;
  const title = () => c.task()?.title ?? c.label();
  const subtitle = () => [c.label(), project(), machine()].filter(Boolean).join(" · ");
  /** When this view first saw the current question (the banner's age; the pane gives no time). */
  // A computed over plain state, not an effect writing a signal (that re-ran the graph inside a run).
  let askedQ: string | null = null;
  let askedT: number | null = null;
  const askedAt = computed(() => {
    const q = c.question();
    if (q !== askedQ) {
      askedQ = q;
      askedT = q ? Date.now() : null;
    }
    return askedT;
  });
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 30000);
  cleanup(() => clearInterval(timer));
  const closeSheet = () => dismissed.set(c.question());
  const keys = () => LIVE_KEYS.filter((k) => MODIFIERS.includes(k.id) || props.store.isValidKey(k.id));

  /** Title menu: display controls first (never a toolbar over the text), then agent actions. */
  const more = (): MenuEntry[] => {
    const t = tools;
    const display: MenuEntry[] = c.pane()
      ? [
          { id: "smaller", label: "Smaller text", disabled: !t.canShrink() },
          { id: "larger", label: "Larger text", disabled: !t.canGrow() },
          { id: "fit", label: "Fit width", checked: t.fitting() },
          // An agent's history is its transcript (the Conversation): a full-screen harness keeps
          // none in candi's scrollback, and harvesting it scrolls the agent on hosts before 0.54.
          ...(c.feed.mode() === "stream" && c.isAgent()
            ? [{ id: "older-note", label: "Earlier output: see Conversation", disabled: true }]
            : c.feed.mode() === "stream" && c.feed.hasOlder()
              ? [{ id: "older", label: "Load earlier output", disabled: c.feed.loadingOlder() }]
              : []),
        ]
      : [];
    const actions = canAct() && c.isAgent() ? ACTIONS : [];
    return [...display, ...actions.map((m, i) => (i === 0 && display.length ? { ...m, separator: true } : m))];
  };

  const onKey = (k: string) => {
    if (MODIFIERS.includes(k)) {
      mods.set(mods().includes(k) ? mods().filter((m) => m !== k) : [...mods(), k]);
      return;
    }
    const held = mods();
    mods.set([]);
    c.key([...held, k].join("+"));
  };
  const submitLine = async () => {
    if (sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      if (await c.prompt(line())) line.set("");
    } catch (e) {
      sendError.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };
  const submitCompose = async () => {
    if (sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      if (await c.prompt(draft())) {
        draft.set("");
        composeOpen.set(false);
      }
    } catch (e) {
      sendError.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };
  const answer = (choice: boolean | "always") => {
    dismissed.set(c.question());
    c.answer(choice);
  };
  const onMore = (id: string) => {
    if (id === "smaller") tools.smaller();
    else if (id === "larger") tools.larger();
    else if (id === "fit") tools.toggleFit();
    else if (id === "older") void c.feed.older().catch(() => {});
    else if (id === "restart") c.restart();
    else if (id === "stop") confirm.set(stopSpec(c.label(), c.task()?.id, c.stop));
    else if (id === "zoom") c.zoom();
    else if (id === "task") props.shell.open({ kind: "view", view: "board", project: c.pane()?.project ?? null });
    else if (id === "copy") void Clipboard.writeText(c.text());
  };
  const position = () => {
    const list = c.tabPanes();
    return { i: list.findIndex((p) => p.id === c.pane()?.id), n: list.length };
  };

  return (
    <View testID="live-pane" class="flex-1 flex-col bg-surface">
      {/* Header: back, centred title you swipe between panes, pane grid. */}
      <View
        testID="live-header"
        class="flex-row items-center gap-2 bg-surface px-3 pb-2 pt-1"
        onPanEnd={(e) => {
          if (e.cancelled || Math.abs(e.translation.x) < SWIPE_MIN || Math.abs(e.translation.x) < Math.abs(e.translation.y)) return;
          c.step(e.translation.x < 0 ? 1 : -1);
        }}
      >
        <RoundButton testID="live-back" label="Back" onPress={props.shell.back}>
          <Text class="font-sans text-[22px] leading-[24px] text-strong">‹</Text>
        </RoundButton>
        <View class="flex-1 flex-col items-center">
          <Menu
            testID="live-menu"
            trigger={
              <BaseButton testID="live-more" accessibilityLabel={`${title()}, options`} class="flex-col items-center rounded-[6px] px-2">
                <Label testID="live-title" size="lg" tone="strong" truncate>{title()}</Label>
                <Label testID="live-name" size="sm" tone="muted" truncate>{subtitle()}</Label>
              </BaseButton>
            }
            items={more()}
            onSelect={onMore}
          />
          <If when={position().n > 1}>
            <View testID="live-dots" class="mt-1 flex-row justify-center gap-1" accessibilityLabel={`pane ${position().i + 1} of ${position().n}`}>
              <Each of={c.tabPanes()}>
                {(p) => <View class={`h-[5px] w-[5px] rounded-full ${p().id === c.pane()?.id ? "bg-strong" : "bg-faint"}`} />}
              </Each>
            </View>
          </If>
        </View>
        <RoundButton testID="live-map" label="Panes in this tab" onPress={() => mapOpen.set(true)}>
          <PaneIcon kind="grid" tone="strong" />
        </RoundButton>
      </View>

      <If when={asking()}>
        <View class="px-3 pb-2">
          <View
            testID="live-banner"
            role="button"
            accessibilityLabel={`${c.label()} needs you`}
            onPress={() => dismissed.set(null)}
            class="h-11 flex-row items-center gap-2 rounded-full bg-tone-amber-bg px-4"
          >
            <Icon name="bell" size={16} tone="amber" />
            <Label testID="live-banner-name" tone="strong" medium>{c.label()}</Label>
            <If when={c.task()?.title}>
              <Label testID="live-banner-task" class="shrink" tone="text" truncate>{`· ${c.task()!.title}`}</Label>
            </If>
            <Label tone="amber" medium>needs you</Label>
            <View class="flex-1" />
            <Label testID="live-banner-age" size="sm" tone="muted">{askAge(askedAt(), now())}</Label>
          </View>
        </View>
      </If>
      <If when={c.approvable() && canAct()}>
        <View class="px-3 pb-2">
          <Banner
            testID="approve-bar"
            tone="blue"
            title={`${c.task()?.id} awaits approval`}
            actions={<ActionButton testID="action-approve" label="Approve" kind="primary" size="md" onPress={c.approve} />}
          />
        </View>
      </If>

      <View testID="live-body" class="flex-1 flex-col">
      <If
        when={c.pane()}
        else={
          <View testID="agent-nopane" class="flex-1 items-center justify-center p-6">
            <Label tone="muted">{`${c.label()} has no pane on this host right now.`}</Label>
          </View>
        }
      >
        <PaneView testID="pane" text={c.text()} fontSize={12} softWrap label={`${c.label()} pane`} onData={props.store.canAct() ? c.onData : undefined}
          onFit={c.owned() && props.store.canAct() ? c.fit : undefined}
          source={c.feed.source}
          cols={c.feed.mode() === "stream" ? c.feed.cols() : undefined}
          revision={c.feed.revision()}
          palette={c.feed.palette()}
          tools={tools}
          feedMode={c.feed.mode()}
          onTerminal={(r) => (term = r)}
        />
      </If>

      <If when={canAct()}>
        <View testID="live-input" class="flex-col gap-2 bg-surface px-3 pb-2 pt-2">
          <View testID="live-prompt" class="h-11 flex-row items-center gap-2 rounded-full bg-raised pl-3 pr-1.5">
            <BaseButton testID="live-compose-open" accessibilityLabel="Multi-line prompt" onPress={() => composeOpen.set(true)} class="h-8 w-6 items-center justify-center">
              <Text class="font-sans text-[20px] leading-[22px] text-muted-foreground">+</Text>
            </BaseButton>
            <Input
              testID="live-prompt-input"
              class="flex-1 font-sans text-[15px] leading-[20px] text-foreground"
              placeholder={`${c.isAgent() ? "Prompt" : "Send to"} ${c.label()}…`}
              value={line()}
              onChange={(e) => line.set(e.value)}
              onSubmit={() => void submitLine()}
            />
            <BaseButton
              testID="live-send"
              accessibilityLabel="Send"
              busy={sending()}
              disabled={!line().trim()}
              onPress={() => void submitLine()}
              class={`h-8 w-8 items-center justify-center rounded-full bg-tone-blue ${line().trim() ? "" : "opacity-50"}`}
            >
              <Text class="font-sans text-[17px] leading-[20px] font-semibold text-on-tone">↑</Text>
            </BaseButton>
          </View>
          <If when={sendError() && !composeOpen()}>
            <Label testID="live-error" size="sm" tone="red">{`✖ ${sendError()}`}</Label>
          </If>
          <KeyCapsule
            testID="keys"
            keys={keys()}
            active={mods()}
            onKey={onKey}
            trailing={
              <>
                <RoundButton testID="keys-keyboard" label="Keyboard" onPress={() => term?.focus()}>
                  <PaneIcon kind="keyboard" tone="strong" />
                </RoundButton>
                <RoundButton testID="keys-compose" label="Compose" onPress={() => composeOpen.set(true)}>
                  <Text class="font-sans text-[16px] leading-[20px] text-strong">✎</Text>
                </RoundButton>
              </>
            }
          />
        </View>
      </If>

      {/* Needs you (mobile-03): the big answers, only the choices the program offers.
          Drawn here, not as a window sheet, so the backdrop leaves the header and banner clear. */}
      <If when={sheetOpen()}>
        <View testID="needs-backdrop" role="button" accessibilityLabel="Close" onPress={closeSheet} class="absolute inset-0 bg-background/60" />
        <View testID="needs-sheet" class="absolute bottom-0 left-0 right-0 flex-col gap-3 rounded-t-[12px] bg-raised px-4 pb-6 pt-2">
          <View testID="needs-handle" role="button" accessibilityLabel="Close" onPress={closeSheet} class="items-center py-1">
            <View class="h-1 w-9 rounded-full bg-faint" />
          </View>
          <View class="flex-row items-center gap-2">
            <Pill label="Needs you" tone="amber" />
            <Label testID="needs-title" class="flex-1" size="lg" tone="strong" truncate>{`${c.label()} ${confirmAsk(c.confirm())}`}</Label>
          </View>
          <InsetCard padded class="flex-col gap-1 bg-surface">
            <Text testID="needs-command" class="font-mono text-[13px] leading-[18px] text-foreground">{c.confirm()?.command ?? c.question() ?? ""}</Text>
            <If when={c.confirm()?.detail}>
              <Label testID="needs-detail" size="sm" tone="muted">{c.confirm()!.detail!}</Label>
            </If>
          </InsetCard>
          <ActionButton testID="needs-yes" label={/command/i.test(c.confirm()?.heading ?? "") ? "Yes, run it" : "Yes"} kind="attention" size="lg" onPress={() => answer(true)} />
          <View class="flex-row gap-2">
            <If when={c.confirm()?.always}>
              <View class="flex-1 flex-col">
                <ActionButton testID="needs-always" label={c.confirm()!.always!.label} kind="neutral" size="lg" onPress={() => answer("always")} />
              </View>
            </If>
            <View class="flex-1 flex-col">
              <ActionButton testID="needs-no" label="No" kind="neutral" size="lg" onPress={() => answer(false)} />
            </View>
          </View>
          <BaseButton
            testID="needs-tell"
            accessibilityLabel={`Tell ${c.label()} what to do instead`}
            onPress={() => {
              closeSheet();
              composeOpen.set(true);
            }}
            class="flex-row"
          >
            <Label size="sm" tone="muted">{`${c.confirm()?.noHint ?? ""} · Tell ${c.label()} what to do instead ›`}</Label>
          </BaseButton>
        </View>
      </If>
      </View>

      <CardSheet testID="compose" open={composeOpen()} onClose={() => composeOpen.set(false)} title={`${c.isAgent() ? "Prompt" : "Send to"} ${c.label()}`}
        footer={<ActionButton testID="compose-send" label="Send" kind="primary" size="lg" busy={sending()} disabled={!draft().trim()} onPress={() => void submitCompose()} />}
      >
        <Input
          testID="compose-input"
          class="flex-1 font-mono text-[15px] leading-[20px] text-foreground"
          multiline
          autoFocus
          placeholder="Multi-line text…"
          value={draft()}
          onChange={(e) => draft.set(e.value)}
        />
        <If when={sendError()}>
          <Label testID="compose-error" size="sm" tone="red">{`✖ ${sendError()}`}</Label>
        </If>
      </CardSheet>

      <ConfirmDialog spec={confirm()} onClose={() => confirm.set(null)} />

      <CardSheet testID="pane-map" open={mapOpen()} onClose={() => mapOpen.set(false)} title="Panes in this tab">
        <View class="flex-row flex-wrap gap-2">
          <Each of={c.tabPanes()}>
            {(p) => (
              <BaseButton
                testID={`map-${p().id.replace(/[^a-zA-Z0-9-]/g, "-")}`}
                accessibilityLabel={paneLabel(p())}
                selected={p().id === c.pane()?.id}
                onPress={() => {
                  c.override.set(p().id);
                  mapOpen.set(false);
                }}
                class={`h-24 w-40 flex-col gap-1 rounded-[12px] p-2.5 ${p().id === c.pane()?.id ? "bg-surface1" : "bg-surface"}`}
              >
                <View class="flex-row items-center gap-1.5">
                  <Label class="flex-1" tone="strong" medium truncate>{paneLabel(p())}</Label>
                  <StatusIndicator status={v3Status(paneStatus(p(), agentOf(props.store, p(), paneLabel(p()))))} showIdle={false} />
                </View>
                <Text class="font-mono text-[11px] leading-[14px] text-muted-foreground line-clamp-3">{lastLine(props.store.paneText()[p().id] ?? "")}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </CardSheet>
    </View>
  );
}

// Mobile live pane (README §6.2): full-screen Terminal, header you swipe to
// the previous / next pane of the host tab, pane map sheet, key bar and a
// compose sheet. The shell's NavPage header above it carries ‹ Back.
import { Clipboard, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { Store } from "../../store";
import {
  BottomSheet,
  Button,
  ContextMeter,
  IconButton,
  KeyBar,
  Menu,
  Mono,
  Sheet,
  StatusGlyph,
  TEXT_SIZE,
  type MenuEntry,
  ConfirmDialog,
  type ConfirmSpec,
} from "../../ui";
import type { NavItem, ShellApi } from "../types";
import type { PaneController } from "./controller";
import { agentOf, lastLine, paneLabel, paneStatus, stopSpec } from "./model";
import { PaneView } from "./PaneView";

export interface LivePaneProps {
  store: Store;
  shell: ShellApi;
  item: NavItem;
  c: PaneController;
}

/** A horizontal drag past this many points switches panes. */
export const SWIPE_MIN = 48;

const MORE: MenuEntry[] = [
  { id: "restart", label: "Restart agent" },
  { id: "stop", label: "Stop agent…", destructive: true },
  { id: "zoom", label: "Zoom on host", separator: true },
  { id: "task", label: "Open task" },
  { id: "copy", label: "Copy screen" },
];

export function LivePane(props: LivePaneProps) {
  const c = props.c;
  const composeOpen = signal(false);
  const mapOpen = signal(false);
  const draft = signal("");
  const sending = signal(false);
  const sendError = signal<string | null>(null);
  const confirm = signal<ConfirmSpec | null>(null);
  const ctrl = signal(false);

  const onKey = (k: string) => {
    if (k === "compose") return composeOpen.set(true);
    if (k === "paste") {
      void Clipboard.readText().then((t) => c.typeText(t)).catch(() => {});
      return;
    }
    c.key(k);
  };
  const submit = async () => {
    if (sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      if (await c.prompt(draft())) {
        draft.set("");
        composeOpen.set(false);
      }
    } catch (e) {
      sendError.set(e instanceof Error ? e.message : String(e));
    } finally {
      sending.set(false);
    }
  };
  const onMore = (id: string) => {
    if (id === "restart") c.restart();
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
    <View testID="live-pane" class="flex-1 flex-col bg-background">
      <View
        testID="live-header"
        class="flex-col gap-0.5 border-b border-border bg-card px-3 py-1.5"
        onPanEnd={(e) => {
          if (e.cancelled || Math.abs(e.translation.x) < SWIPE_MIN || Math.abs(e.translation.x) < Math.abs(e.translation.y)) return;
          c.step(e.translation.x < 0 ? 1 : -1);
        }}
      >
        <View class="flex-row items-center gap-2">
          <StatusGlyph testID="live-status" status={c.status()} variant="board" />
          <Text testID="live-name" class={`flex-1 ${TEXT_SIZE.base} font-semibold text-foreground line-clamp-1`}>{c.label()}</Text>
          <If when={c.tabPanes().length > 1}>
            <IconButton testID="live-map" icon="▦" label="Pane map" size="lg" onPress={() => mapOpen.set(true)} />
          </If>
          <If when={props.store.canAct() && c.isAgent()}>
            <Menu testID="live-menu" trigger={<IconButton testID="live-more" icon="⋯" label="More" size="lg" />} items={MORE} onSelect={onMore} />
          </If>
        </View>
        <View class="flex-row items-center gap-2">
          <Mono testID="live-task" size="xs" tone="subtext" truncate>
            {[c.task()?.id, c.phrase()].filter(Boolean).join(" · ") || (c.isAgent() ? "no task" : c.pane()?.cwd ?? "")}
          </Mono>
          <If when={typeof c.agent()?.context_used === "number"}>
            <ContextMeter used={c.agent()!.context_used!} />
          </If>
        </View>
        <If when={position().n > 1}>
          <View testID="live-dots" class="flex-row justify-center gap-1" accessibilityLabel={`pane ${position().i + 1} of ${position().n}`}>
            <Each of={c.tabPanes()}>
              {(p) => <View class={`h-1.5 w-1.5 rounded-full ${p().id === c.pane()?.id ? "bg-primary" : "bg-surface1"}`} />}
            </Each>
          </View>
        </If>
      </View>

      <If when={c.question() && props.store.canAct()}>
        <View testID="callout" class="flex-row items-center gap-2 border-b border-destructive bg-err/10 px-3 py-2">
          <Mono testID="callout-text" class="flex-1" size="xs" truncate>{c.question() ?? ""}</Mono>
          <Button testID="callout-yes" label="Yes" variant="primary" size="lg" onPress={() => c.answer(true)} />
          <Button testID="callout-no" label="No" variant="outline" size="lg" onPress={() => c.answer(false)} />
        </View>
      </If>
      <If when={c.approvable() && props.store.canAct()}>
        <View testID="approve-bar" class="flex-row items-center gap-2 border-b border-border bg-card px-3 py-2">
          <Mono class="flex-1" size="xs" tone="review" truncate>{`${c.task()?.id} awaits approval`}</Mono>
          <Button testID="action-approve" label="Approve" variant="primary" size="lg" onPress={c.approve} />
        </View>
      </If>

      <If
        when={c.pane()}
        else={
          <View testID="agent-nopane" class="flex-1 items-center justify-center p-6">
            <Mono tone="muted">{`${c.label()} has no pane on this host right now.`}</Mono>
          </View>
        }
      >
        <PaneView testID="pane" text={c.text()} fontSize={12} touch label={`${c.label()} pane`} onData={props.store.canAct() ? c.onData : undefined}
          source={c.feed.source}
          cols={c.feed.mode() === "stream" ? c.feed.cols() : undefined}
          revision={c.feed.revision()}
          palette={c.feed.palette()}
          onOlder={() => void c.feed.older().catch(() => {})}
          hasOlder={c.feed.mode() === "stream" && c.feed.hasOlder()}
          loadingOlder={c.feed.loadingOlder()}
          feedMode={c.feed.mode()}
        />
      </If>

      <If when={props.store.canAct() && c.pane()}>
        <KeyBar testID="keybar" keys={c.keyBar} onKey={onKey} ctrl={ctrl()} onCtrlChange={(v) => ctrl.set(v)} />
      </If>

      <BottomSheet testID="compose" open={composeOpen()} onClose={() => composeOpen.set(false)} title={`${c.isAgent() ? "Prompt" : "Send to"} ${c.label()}`}
        footer={<Button testID="compose-send" label="Send ▶" variant="primary" size="lg" busy={sending()} disabled={!draft().trim()} onPress={() => void submit()} />}
      >
        <Input
          testID="compose-input"
          class={`flex-1 font-mono ${TEXT_SIZE.base} text-foreground`}
          multiline
          autoFocus
          placeholder="Multi-line text…"
          value={draft()}
          onChange={(e) => draft.set(e.value)}
        />
        <If when={sendError()}>
          <Mono testID="compose-error" size="xs" tone="error">{`✖ ${sendError()}`}</Mono>
        </If>
      </BottomSheet>

      <ConfirmDialog spec={confirm()} onClose={() => confirm.set(null)} />

      <Sheet testID="pane-map" side="bottom" open={mapOpen()} onClose={() => mapOpen.set(false)} title="Panes in this tab">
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
                class={`h-24 w-40 flex-col gap-1 rounded-(--radius) border p-2 ${p().id === c.pane()?.id ? "border-ring" : "border-border"} bg-card`}
              >
                <View class="flex-row items-center gap-1">
                  <StatusGlyph status={paneStatus(p(), agentOf(props.store, p(), paneLabel(p())))} variant="board" size="xs" />
                  <Mono size="xs" bold truncate>{paneLabel(p())}</Mono>
                </View>
                <Mono size="2xs" tone="muted" class="line-clamp-3">{lastLine(props.store.paneText()[p().id] ?? "")}</Mono>
              </BaseButton>
            )}
          </Each>
        </View>
      </Sheet>
    </View>
  );
}

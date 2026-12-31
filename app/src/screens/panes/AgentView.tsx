// Desktop / tablet agent view (README §4.5): header, actions, needs-you
// callout, the pane's Terminal, composer. Tabs and splits around it are the
// shell's (app-side layout); ⊟ asks the shell for a split.
import { Clipboard, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { Store } from "../../store";
import {
  Badge,
  Button,
  ContextMeter,
  IconButton,
  Menu,
  Mono,
  StatusGlyph,
  TEXT_SIZE,
  type MenuEntry,
  ConfirmDialog,
  type ConfirmSpec,
} from "../../ui";
import type { NavItem, ShellApi } from "../types";
import type { PaneController } from "./controller";
import { paneItem, paneLabel, stopSpec } from "./model";
import { PaneView } from "./PaneView";

export interface AgentViewProps {
  store: Store;
  shell: ShellApi;
  item: NavItem;
  c: PaneController;
}

const AGENT_MENU: MenuEntry[] = [
  { id: "restart", label: "Restart Agent" },
  { id: "stop", label: "Stop Agent…", destructive: true },
  { id: "zoom", label: "Zoom on Host", separator: true },
  { id: "copy", label: "Copy Pane Id" },
];
const SHELL_MENU: MenuEntry[] = [
  { id: "zoom", label: "Zoom on Host" },
  { id: "copy", label: "Copy Pane Id" },
];

export function AgentView(props: AgentViewProps) {
  const c = props.c;
  const composerOpen = signal(true);
  const draft = signal("");
  const sending = signal(false);
  const sendError = signal<string | null>(null);
  const confirm = signal<ConfirmSpec | null>(null);
  const item = props.item;
  const where = () => {
    const parts: string[] = [];
    const project = c.pane()?.project ?? (item.kind === "agent" ? item.project : null);
    if (project) parts.push(project);
    const machine = item.kind === "agent" ? item.machine ?? props.store.conn().machine : null;
    if (machine) parts.push(`on ${machine}`);
    return parts.join(" ");
  };
  const splitTargets = (): MenuEntry[] =>
    props.store
      .panes()
      .filter((p) => p.id !== c.pane()?.id && p.kind !== "board")
      .map((p) => ({ id: p.id, label: paneLabel(p) }));

  const submit = async () => {
    if (sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      if (await c.prompt(draft())) draft.set("");
    } catch (e) {
      sendError.set(e instanceof Error ? e.message : String(e));
    } finally {
      sending.set(false);
    }
  };
  const onMenu = (id: string) => {
    if (id === "restart") c.restart();
    else if (id === "stop") confirm.set(stopSpec(c.label(), c.task()?.id, c.stop));
    else if (id === "zoom") c.zoom();
    else if (id === "copy") {
      const p = c.pane();
      if (p) void Clipboard.writeText(p.id);
    }
  };

  return (
    <View testID="agent-view" class="flex-1 flex-col bg-background">
      {/* Header (56pt): identity, task line, actions. */}
      <View testID="agent-header" class="flex-row items-start gap-3 border-b border-border px-4 py-2">
        <View class="flex-1 flex-col gap-0.5">
          <View class="flex-row items-center gap-2">
            <StatusGlyph testID="agent-status" status={c.status()} variant="board" size="lg" />
            <Text testID="agent-name" class={`${TEXT_SIZE.lg} font-semibold text-foreground`}>{c.label()}</Text>
            <If when={c.agent()?.kind}>
              <Badge testID="agent-harness" label={c.agent()!.kind!} tone="accent" />
            </If>
            <If when={c.agent()?.role}>
              <Mono size="xs" tone="muted">{c.agent()!.role!}</Mono>
            </If>
            <Mono testID="agent-where" size="xs" tone="muted" truncate>{where()}</Mono>
          </View>
          <View class="flex-row items-center gap-2">
            <If
              when={c.task()}
              else={
                <Mono testID="agent-cwd" size="xs" tone="muted" truncate>
                  {c.isAgent() ? "no task" : c.pane()?.cwd ?? c.pane()?.title ?? ""}
                </Mono>
              }
            >
              <BaseButton testID="agent-task" accessibilityLabel={`Task ${c.task()!.id}`} onPress={() => props.shell.inspect(item)} class="flex-row items-center gap-1 rounded-sm hover:bg-accent">
                <Mono size="xs" tone="accent">{c.task()!.id}</Mono>
                <Mono size="xs" tone="subtext" truncate>{`— ${c.task()!.title}`}</Mono>
              </BaseButton>
            </If>
            <If when={c.phrase()}>
              <Mono testID="agent-phrase" size="xs" tone={c.status() === "working" ? "info" : c.approvable() || c.question() ? "error" : "muted"}>
                {`· ${c.phrase()}`}
              </Mono>
            </If>
            <If when={typeof c.agent()?.context_used === "number"}>
              <ContextMeter testID="agent-context" used={c.agent()!.context_used!} />
            </If>
          </View>
        </View>
        <If when={props.store.canAct() && c.pane()}>
          <View testID="agent-actions" class="flex-row items-center gap-1.5">
            <If when={c.approvable()}>
              <Button testID="action-approve" label="Approve" variant="primary" size="sm" busy={props.store.pending().includes(`reviewApprove:${c.task()?.id}`)} onPress={c.approve} />
            </If>
            <Button testID="action-prompt" label={c.isAgent() ? "Prompt…" : "Send…"} variant={c.approvable() ? "secondary" : "primary"} size="sm" onPress={() => composerOpen.set(!composerOpen())} />
            <Button testID="action-esc" label="Esc" variant="outline" size="sm" onPress={c.esc} />
            <Menu
              testID="split-menu"
              trigger={<IconButton testID="action-split" icon="⊟" label="Split right with…" size="sm" />}
              items={splitTargets()}
              onSelect={(id) => {
                const p = props.store.panes().find((x) => x.id === id);
                if (p) props.shell.open(paneItem(p, item), "split");
              }}
            />
            <Menu testID="agent-menu" trigger={<IconButton testID="action-more" icon="⋯" label="More" size="sm" />} items={c.isAgent() ? AGENT_MENU : SHELL_MENU} onSelect={onMenu} />
          </View>
        </If>
      </View>

      {/* Needs-you callout (G3 fallback: a `(y/n)` last line). */}
      <If when={c.question() && props.store.canAct()}>
        <View testID="callout" class="mx-3 mt-3 flex-row items-center gap-3 rounded-(--radius) border border-destructive bg-err/10 px-3 py-2">
          <StatusGlyph status="needs-you" variant="board" />
          <Mono testID="callout-text" class="flex-1" truncate>{c.question() ?? ""}</Mono>
          <Button testID="callout-yes" label="Yes" keyHint="y" variant="primary" size="sm" onPress={() => c.answer(true)} />
          <Button testID="callout-no" label="No" keyHint="n" variant="outline" size="sm" onPress={() => c.answer(false)} />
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
        <PaneView testID="pane" text={c.text()} allowWrap label={`${c.label()} pane`} onData={props.store.canAct() ? c.onData : undefined}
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

      {/* Composer: one paste then Enter. */}
      <If when={composerOpen() && props.store.canAct() && c.pane()}>
        <View testID="composer" class="flex-row items-end gap-2 border-t border-border bg-card px-3 py-2">
          <Text class={`${TEXT_SIZE.sm} text-muted-foreground`}>✎</Text>
          <Input
            testID="composer-input"
            class={`flex-1 font-mono ${TEXT_SIZE.sm} text-foreground`}
            multiline
            submitBehavior="submit"
            placeholder={`${c.isAgent() ? "Prompt" : "Send to"} ${c.label()}…`}
            value={draft()}
            onChange={(e) => draft.set(e.value)}
            onSubmit={() => void submit()}
          />
          <Button testID="composer-send" label="Send" keyHint="⏎" variant="primary" size="sm" busy={sending()} disabled={!draft().trim()} onPress={() => void submit()} />
        </View>
      </If>
      <If when={sendError() && composerOpen() && c.pane()}>
        <Mono testID="composer-error" class="bg-card px-3 pb-2" size="xs" tone="error">{`✖ ${sendError()}`}</Mono>
      </If>

      <ConfirmDialog spec={confirm()} onClose={() => confirm.set(null)} />
    </View>
  );
}

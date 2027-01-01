// Desktop / tablet agent pane (v3, design/previews/v3/desktop-main.png): one
// 28 pt header line (harness, name, muted task · cwd, status, split / zoom / ⋯),
// a pending confirm inline in that line (amber Needs you, the question, Yes /
// No) so it never covers the terminal, the full-bleed terminal on surface and,
// on the focused pane of a host split only, a slim prompt line (the terminal's
// own prompt shows anyway). A collapsed pane (a column too short to read)
// keeps only its header. Display controls, context, Approve, Esc and agent
// actions are in ⋯. Tabs and splits around it are the shell's.
import { Clipboard, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { Store } from "../../store";
import {
  ActionButton,
  ConfirmDialog,
  type ConfirmSpec,
  errorText,
  HarnessIcon,
  Label,
  Menu,
  type MenuEntry,
  Pill,
  StatusIndicator,
  v3Status,
} from "../../ui";
import type { NavItem } from "../types";
import type { PaneHostApi } from "./index";
import type { PaneController } from "./controller";
import { paneItem, paneLabel, stopSpec, tildePath } from "./model";
import { HeaderButton } from "./PaneIcons";
import { createPaneTools, paneDisplay, PaneView } from "./PaneView";

export interface AgentViewProps {
  store: Store;
  shell: PaneHostApi;
  item: NavItem;
  c: PaneController;
  /** Inside the v4 workspace's Terminal tab: the workspace draws the composer and the prompt bar. */
  framed?: boolean;
}

export function AgentView(props: AgentViewProps) {
  const c = props.c;
  const draft = signal("");
  const sending = signal(false);
  const sendError = signal<string | null>(null);
  const confirm = signal<ConfirmSpec | null>(null);
  const tools = createPaneTools();
  const item = props.item;
  const canAct = () => props.store.canAct() && !!c.pane();
  const focused = () => props.shell.paneFocused?.() ?? true;
  const collapsed = () => props.shell.paneCollapsed?.() ?? false;
  /** The muted part of the header line: task title · cwd (or the shell's title). */
  const sub = () => {
    const parts: string[] = [];
    const t = c.task();
    if (t) parts.push(t.title);
    else if (c.isAgent()) parts.push("no task");
    const cwd = c.pane()?.cwd ?? (!c.isAgent() ? c.pane()?.title : null);
    if (cwd) parts.push(tildePath(cwd));
    return parts.join(" · ");
  };
  const splitTargets = (): MenuEntry[] =>
    props.store
      .panes()
      .filter((p) => p.id !== c.pane()?.id && p.kind !== "board")
      .map((p) => ({ id: p.id, label: paneLabel(p) }));

  /** ⋯: display first, then what the agent knows about itself, then actions. */
  const more = (): MenuEntry[] => {
    const t = tools;
    const list: MenuEntry[] = [];
    const used = c.agent()?.context_used;
    const model = c.agent()?.model;
    if (typeof model === "string" && model) list.push({ id: "info-model", label: model, disabled: true });
    if (typeof used === "number") list.push({ id: "info-context", label: `Context ${Math.round(used * 100)}% used`, disabled: true });
    if (c.pane()) {
      const display: MenuEntry[] = [
        { id: "smaller", label: "Smaller Text", disabled: !t.canShrink() },
        { id: "larger", label: "Larger Text", disabled: !t.canGrow() },
        { id: "fit", label: "Fit Width", checked: t.fitting() },
        { id: "wrap", label: "Wrap Long Lines", checked: paneDisplay.wrap() },
      ];
      if (c.feed.mode() === "stream" && c.feed.hasOlder()) display.push({ id: "older", label: "Load Earlier Output", disabled: c.feed.loadingOlder() });
      list.push(...display.map((m, i) => (i === 0 && list.length ? { ...m, separator: true } : m)));
    }
    if (canAct()) {
      const actions: MenuEntry[] = [];
      if (c.approvable()) actions.push({ id: "approve", label: `Approve ${c.task()?.id ?? ""}`.trim() });
      if (c.isAgent()) actions.push({ id: "prompt-esc", label: "Send Esc" }, { id: "restart", label: "Restart Agent" }, { id: "stop", label: "Stop Agent…", destructive: true });
      else actions.push({ id: "prompt-esc", label: "Send Esc" });
      actions.push({ id: "copy", label: "Copy Pane Id" });
      list.push(...actions.map((m, i) => (i === 0 && list.length ? { ...m, separator: true } : m)));
    }
    return list;
  };

  const submit = async () => {
    if (sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      if (await c.prompt(draft())) draft.set("");
    } catch (e) {
      sendError.set(errorText(e));
    } finally {
      sending.set(false);
    }
  };
  const onMenu = (id: string) => {
    if (id === "smaller") tools.smaller();
    else if (id === "larger") tools.larger();
    else if (id === "fit") tools.toggleFit();
    else if (id === "wrap") tools.toggleWrap();
    else if (id === "older") void c.feed.older().catch(() => {});
    else if (id === "approve") c.approve();
    else if (id === "prompt-esc") c.esc();
    else if (id === "restart") c.restart();
    else if (id === "stop") confirm.set(stopSpec(c.label(), c.task()?.id, c.stop));
    else if (id === "copy") {
      const p = c.pane();
      if (p) void Clipboard.writeText(p.id);
    }
  };
  const asking = () => !props.framed && !!c.confirm() && props.store.canAct();
  const status = () => v3Status(c.status());

  return (
    <View testID="agent-view" class="flex-1 flex-col bg-surface">
      {/* One 28 pt line: identity, muted task · cwd, inline confirm, icon buttons. */}
      <View
        testID="agent-header"
        tooltip={props.shell.paneId ? <HeaderTip text={`${c.label()} · pane ${props.shell.paneId}`} /> : undefined}
        class="h-7 flex-row items-center gap-2 border-b border-hairline bg-surface pl-3 pr-1.5">
        <If when={c.agent()?.kind}>
          <HarnessIcon testID="agent-harness" harness={c.agent()!.kind!} />
        </If>
        <Label testID="agent-name" tone="strong" medium>{c.label()}</Label>
        <If when={!asking()}>
          <BaseButton
            testID="agent-task"
            accessibilityLabel={c.task() ? `Task ${c.task()!.id}` : sub()}
            onPress={() => props.shell.inspect(item)}
            class="shrink flex-row items-center rounded-[4px] px-1 hover:bg-raised"
          >
            <Label testID="agent-sub" tone="muted" truncate>{sub()}</Label>
          </BaseButton>
          <If when={c.approvable()}>
            <Pill testID="agent-approval" label="Approval" tone="blue" />
          </If>
          <If when={status() !== "idle" && status() !== "needs-you"}>
            <StatusIndicator testID="agent-status" status={status()} showIdle={false} />
          </If>
        </If>
        <If when={asking()}>
          <View testID="callout" class="flex-1 flex-row items-center gap-2">
            <Pill label="Needs you" tone="amber" />
            <Label testID="callout-text" class="flex-1" tone="text" truncate>{c.question() ?? ""}</Label>
            <ActionButton testID="callout-yes" label="Yes" kind="attention" size="sm" onPress={() => c.answer(true)} />
            <ActionButton testID="callout-no" label="No" kind="neutral" size="sm" onPress={() => c.answer(false)} />
          </View>
        </If>
        <If when={!asking()}>
          <View class="flex-1" />
        </If>
        <View testID="agent-tools" class="flex-row items-center gap-0.5">
          <If when={splitTargets().length > 0}>
            <Menu
              testID="split-menu"
              trigger={<HeaderButton testID="action-split" icon="split" label="Split right with…" />}
              items={splitTargets()}
              onSelect={(id) => {
                const p = props.store.panes().find((x) => x.id === id);
                if (p) props.shell.open(paneItem(p, item), "split");
              }}
            />
          </If>
          <If when={canAct()}>
            <HeaderButton testID="action-zoom" icon="zoom" label="Zoom pane on host" onPress={c.zoom} />
          </If>
          <If when={more().length > 0}>
            <Menu testID="agent-menu" trigger={<HeaderButton testID="action-more" icon="more" label="More" />} items={more()} onSelect={onMenu} />
          </If>
        </View>
      </View>

      <If when={!collapsed()}>
        <If
          when={c.pane()}
          else={
            <View testID="agent-nopane" class="flex-1 items-center justify-center p-6">
              <Label tone="muted">{`${c.label()} has no pane on this host right now.`}</Label>
            </View>
          }
        >
          <PaneView testID="pane" text={c.text()} softWrap={paneDisplay.wrap()} label={`${c.label()} pane`} onData={props.store.canAct() ? c.onData : undefined}
            source={c.feed.source}
            cols={c.feed.mode() === "stream" ? c.feed.cols() : undefined}
            revision={c.feed.revision()}
            palette={c.feed.palette()}
            tools={tools}
            feedMode={c.feed.mode()}
          />
        </If>
      </If>

      {/* Slim prompt line: Enter sends (agent_prompt, or pane_send + Enter for a shell). */}
      <If when={!props.framed && canAct() && focused() && !collapsed()}>
        <View testID="composer" class="h-8 flex-row items-center gap-2 border-t border-hairline bg-surface px-3">
          <Text class="font-mono text-[13px] leading-[18px] text-faint">›</Text>
          <Input
            testID="composer-input"
            class="flex-1 font-mono text-[13px] leading-[18px] text-foreground"
            placeholder={`${c.isAgent() ? "Prompt" : "Send to"} ${c.label()}…`}
            value={draft()}
            onChange={(e) => draft.set(e.value)}
            onSubmit={() => void submit()}
          />
          <If when={draft().trim() || sending()}>
            <ActionButton testID="composer-send" label="Send" trailing="⏎" kind="ghost" size="sm" busy={sending()} onPress={() => void submit()} />
          </If>
        </View>
      </If>
      <If when={!props.framed && sendError() && canAct() && focused() && !collapsed()}>
        <Label testID="composer-error" class="bg-surface px-3 pb-1.5" size="sm" tone="red">{`✖ ${sendError()}`}</Label>
      </If>

      <ConfirmDialog spec={confirm()} onClose={() => confirm.set(null)} />
    </View>
  );
}

/** The header's tooltip (the host pane id lives here, not in a second title bar). */
function HeaderTip(props: { text: string }) {
  return (
    <View class="rounded-sm border border-border bg-popover px-2 py-1">
      <Text class="font-mono text-[11px] leading-[14px] text-popover-foreground">{props.text}</Text>
    </View>
  );
}

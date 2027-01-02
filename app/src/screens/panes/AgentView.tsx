// Desktop / tablet agent pane (v3, design/previews/v3/desktop-main.png): one
// 28 pt header line (harness, name, muted task · cwd, status, split / zoom / ⋯),
// a pending confirm inline in that line (amber Needs you, the question, Yes /
// No) so it never covers the terminal, the full-bleed terminal on surface and,
// on the focused pane of a host split only, a slim prompt line (the terminal's
// own prompt shows anyway). A collapsed pane (a column too short to read)
// keeps only its header. Display controls, context, Approve, Esc and agent
// actions are in ⋯. Tabs and splits around it are the shell's.
import { cleanup, Clipboard, effect, keymap, platform, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { Store } from "../../store";
import {
  ActionButton,
  ConfirmDialog,
  type ConfirmSpec,
  errorText,
  HarnessIcon,
  Icon,
  IconButton,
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
import { focusBindings, LEAVE_FOCUS_KEY, paneItem, parseTerminalData, paneLabel, refusalHelp, stopSpec, tildePath } from "./model";
import { HeaderButton } from "./PaneIcons";
import { createPaneTools, paneDisplay, PaneView } from "./PaneView";

export interface AgentViewProps {
  store: Store;
  shell: PaneHostApi;
  item: NavItem;
  c: PaneController;
  /** Inside the v4 workspace's Terminal tab: the workspace draws the composer and the prompt bar;
   * the bar above the terminal is the v5 frame bar (program, pane · size · cwd, copy / search / pop out). */
  framed?: boolean;
  /** In a workspace split: the terminal alone, no bar (the split panel has its own header). */
  bare?: boolean;
  /** A shell pane's own view: enter focus mode as soon as the pane is there. */
  autoFocus?: boolean;
}

/** Shell panes already put in focus mode once (AgentView `autoFocus`). */
const autoFocusedPanes = new Set<string>();

/** The framed bar's muted part: `pane id · cols×rows · cwd`, each when known. */
export function frameMeta(pane: string | null | undefined, size: { cols: number; rows: number } | null, cwd: string | null | undefined): string {
  return [pane, size && size.cols > 0 && size.rows > 0 ? `${size.cols}×${size.rows}` : null, cwd ? tildePath(cwd) : null].filter(Boolean).join(" · ");
}

export function AgentView(props: AgentViewProps) {
  const c = props.c;
  // Draws the pane: the controller's feed streams (or polls) while this view is mounted.
  cleanup(c.attach());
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
      // An agent's history is its transcript (the Conversation): a full-screen harness keeps none
      // in candi's scrollback, and harvesting it scrolls the agent on hosts before 0.54.
      if (c.feed.mode() === "stream" && c.isAgent()) display.push({ id: "older-note", label: "Earlier Output: See Conversation", disabled: true });
      else if (c.feed.mode() === "stream" && c.feed.hasOlder()) display.push({ id: "older", label: "Load Earlier Output", disabled: c.feed.loadingOlder() });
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
  /** The framed bar: the pane's program (its foreground process, else what reports its status, else the harness). */
  const program = () => {
    const p = c.pane();
    return p?.process?.name || p?.program_status?.app || c.agent()?.kind || (c.isAgent() ? "agent" : "shell");
  };
  /** The host grid while streaming (the VtScreen follows the host pane's size). */
  const hostSize = () => {
    if (c.feed.mode() !== "stream") return null;
    c.feed.revision();
    const vt = c.feed.screen();
    return { cols: vt.cols, rows: vt.rows };
  };
  const copied = signal(false);
  const copyScreen = () => {
    void Clipboard.writeText(c.text()).then(() => {
      copied.set(true);
      setTimeout(() => copied.set(false), 1200);
    });
  };
  /** Find in the pane's text: the query and how many lines hold it. */
  const finding = signal(false);
  const query = signal("");
  const matches = () => {
    const q = query().trim().toLowerCase();
    return q ? c.text().split("\n").filter((l) => l.toLowerCase().includes(q)).length : 0;
  };
  const popOut = () => {
    const p = c.pane();
    if (p) props.shell.open(paneItem(p, item), "tab");
  };
  const asking = () => !props.framed && !!c.confirm() && props.store.canAct();
  const status = () => v3Status(c.status());

  // Focus mode (framed Terminal tab): every key goes to the pane. The keys the app (or the
  // platform's text input) would take are bound here while focused, newest binding first.
  const canFocus = () => !!props.framed && canAct();
  const typing = () => canFocus() && c.focused();
  const mac = platform.os === "macos" || platform.os === "ios";
  effect(() => {
    if (!typing()) return;
    const off: (() => void)[] = [];
    const bind = (k: string, run: () => void) => {
      try {
        off.push(keymap.bind(k, run, { when: "always", overFocused: true, repeat: true }));
      } catch {
        // a keystroke the platform keeps (Ctrl+Q on Linux): it stays the platform's
      }
    };
    bind(LEAVE_FOCUS_KEY, () => c.setFocused(false));
    for (const [stroke, key] of focusBindings(mac)) bind(stroke, () => c.keys([key]));
    bind(mac ? "mod+v" : "ctrl+shift+v", () => void Clipboard.readText().then((t) => t && c.typeText(t)));
    return () => off.forEach((f) => f());
  });
  /**
   * Keys the Terminal reports. On a real GTK host the native terminal takes the click, so
   * pane-frame's onPress never fires: in the framed view the first real keystroke (not the
   * emulator's answers to queries) starts focus mode too, then goes to the pane. Not after a
   * refusal: the banner stays until "Type in terminal" or dismiss.
   */
  const typed = (data: string) => {
    if (props.framed && canFocus() && !c.focused() && !c.refused() && parseTerminalData(data).length > 0) c.setFocused(true);
    c.onData(data);
  };
  // Once per pane per app session, as soon as the pane is there: leaving stays left,
  // even when the view is mounted again (pane list refresh, tab switch).
  effect(() => {
    const id = c.pane()?.id;
    if (!props.autoFocus || !id || autoFocusedPanes.has(id) || !canFocus()) return;
    autoFocusedPanes.add(id);
    queueMicrotask(() => c.setFocused(true));
  });
  /** Leaves focus mode when the device can no longer act (read-only, pane gone). */
  effect(() => {
    if (!canFocus() && c.focused()) c.setFocused(false);
  });

  return (
    <View testID="agent-view" class="flex-1 flex-col bg-surface">
      {/* v5 frame bar (30 pt): terminal icon, program, `pane · cols×rows · cwd`, copy / search / pop out. */}
      <If when={props.framed && !props.bare}>
        <View testID="frame-bar" class={`h-[30px] flex-row items-center gap-2 border-b bg-surface pl-3 pr-1.5 ${typing() ? "border-tone-blue" : "border-hairline"}`}>
          <Icon name="square-terminal" size={14} tone={typing() ? "blue" : "muted"} />
          <If
            when={typing()}
            else={
              <>
                <Text testID="frame-program" class="font-sans text-[12px] leading-[16px] font-medium text-foreground">{program()}</Text>
                <Text testID="frame-meta" class="flex-1 font-mono text-[11.5px] leading-[15px] text-faint line-clamp-1">{frameMeta(c.pane()?.id, hostSize(), c.pane()?.cwd)}</Text>
              </>
            }>
            <Text testID="frame-typing" class="font-sans text-[12px] leading-[16px] font-medium text-tone-blue">{`Typing into ${c.label()}`}</Text>
            <Text testID="frame-leave" class="flex-1 font-sans text-[11.5px] leading-[15px] text-faint line-clamp-1">{`${keymap.label(LEAVE_FOCUS_KEY)} or Esc Esc to leave`}</Text>
            <Text testID="frame-poll" class="absolute bottom-0 left-0 font-sans text-[10px] leading-[12px] text-faint opacity-0" accessibilityElementsHidden>{`${c.feed.mode()} ${c.feed.pollMs()}`}</Text>
          </If>
          <If when={canFocus()}>
            <ActionButton
              testID="frame-type"
              label={typing() ? "Stop typing" : "Type in terminal"}
              kind={typing() ? "primary" : "ghost"}
              size="sm"
              onPress={() => c.setFocused(!c.focused())}
            />
          </If>
          <If when={finding()}>
            <Input
              testID="frame-find"
              class="w-[140px] rounded-sm bg-raised px-1.5 font-mono text-[11.5px] leading-[15px] text-foreground"
              placeholder="Find in pane"
              value={query()}
              onChange={(e) => query.set(e.value)}
            />
            <Text testID="frame-find-count" class="font-sans text-[11px] leading-[14px] text-faint">{query().trim() ? `${matches()} ${matches() === 1 ? "line" : "lines"}` : ""}</Text>
          </If>
          <If when={copied()}>
            <Text testID="frame-copied" class="font-sans text-[11px] leading-[14px] text-faint">Copied</Text>
          </If>
          <IconButton testID="frame-copy" icon="copy" label="Copy the screen" size="sm" tone="muted" disabled={!c.pane()} onPress={copyScreen} />
          <IconButton testID="frame-search" icon="search" label="Find in pane" size="sm" tone="muted" selected={finding()} disabled={!c.pane()} onPress={() => (finding.set(!finding()), query.set(""))} />
          <IconButton testID="frame-popout" icon="external-link" label="Open the pane in its own tab" size="sm" tone="muted" disabled={!c.pane()} onPress={popOut} />
        </View>
      </If>
      {/* The host refused typing (a candi confirm for shell panes): say why, once, under the bar. */}
      <If when={props.framed && !props.bare && !typing() && c.refused()}>
        <View testID="frame-refused" class="flex-row items-center gap-2 border-b border-hairline bg-surface px-3 py-1.5">
          <Icon name="circle-alert" size={14} tone="amber" />
          <Text testID="frame-refused-text" class="flex-1 font-sans text-[12px] leading-[16px] text-tone-amber">{refusalHelp(c.refused() ?? "", c.pane()?.id)}</Text>
          <IconButton testID="frame-refused-close" icon="x" label="Dismiss" size="sm" tone="muted" onPress={c.dismissRefused} />
        </View>
      </If>
      {/* One 28 pt line: identity, muted task · cwd, inline confirm, icon buttons. */}
      <If when={!props.framed}>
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
      </If>

      <If when={!collapsed()}>
        <If
          when={c.pane()}
          else={
            <View testID="agent-nopane" class="flex-1 items-center justify-center p-6">
              <Label tone="muted">{`${c.label()} has no pane on this host right now.`}</Label>
            </View>
          }
        >
          <View
            testID="pane-frame"
            class={`flex-1 flex-col ${typing() ? "border-2 border-tone-blue" : ""}`}
            onPress={() => {
              // One stable handler: a handler that appears on leave would take a click still in flight.
              if (canFocus() && !c.focused()) c.setFocused(true);
            }}>
            <PaneView testID="pane" text={c.text()} softWrap={!typing() && paneDisplay.wrap()} label={`${c.label()} pane`} onData={props.store.canAct() ? typed : undefined}
              source={c.feed.source}
              cols={c.feed.mode() === "stream" ? c.feed.cols() : undefined}
              revision={c.feed.revision()}
              palette={c.feed.palette()}
              tools={tools}
              feedMode={c.feed.mode()}
              active={typing()}
              onFit={c.owned() && canAct() ? c.fit : undefined}
            />
          </View>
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

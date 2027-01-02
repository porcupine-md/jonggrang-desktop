// App-level toasts (docs/design/README.md §4.8): an agent that starts needing
// you or finishes raises a toast on every screen, desktop and mobile. Pressing
// the toast (or Open) shows that agent's pane view. Needs-you toasts are amber
// (v3 Banner + Pill, UI font); red stays for the error toasts below.
import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { Toast as BaseToast, ToastStack } from "nsh/base";
import type { JgEvent, Store } from "../store";
import { resolveAgentStatus, type AgentStatus } from "../ui/tokens";
import type { NavItem, ShellApi } from "../screens";
import { inboxCounts, isNeedsYou, observeStatuses, paneOf } from "../screens/inbox/model";
import { ActionButton, Banner, IconButton, Pill, TEXT_SIZE, TONE_BORDER, TONE_TEXT, V3_RADIUS, type BannerTone } from "../ui";
import { errorText, isTeamNotRunning } from "../ui/errors";
import { currentProjectName } from "./status";

/** How long a toast stays (ms), and how many show at once (§4.8; two since v6-inbox-polish: a
 * third covered the Board's banner row). */
export const TOAST_MS = 6000;
export const TOAST_MAX = 2;

/** Desktop: the stack's bottom edge (pt) inside the sidebar column, just above its 40pt footer.
 * The stack lives in the sidebar panel and takes its live width (resizable 200–400) less
 * TOAST_INSET a side, so it never reaches into the main pane (the composer, an approval card's
 * buttons). At the top right it covered the Board's column headers, banner buttons and the
 * inspector's task description (BB-10). With no docked sidebar (hidden, or tablet) the toasts are
 * an in-flow band at the top of the main area instead (AppToastBand): it pushes the view down
 * rather than covering any of it. */
export const TOAST_BOTTOM = 48;
export const TOAST_INSET = 8;

/**
 * Whether an agent's status change is a finish worth a toast: done after it was seen working
 * since connect and since its last finish (a permission prompt in between still counts). A booted
 * agent leaving the trust prompt (needs-you → done, BB-10), an idle one whose pane reads done
 * again, or one seen for the first time is not.
 */
export const isRealFinish = (workedSinceFinish: boolean, status: AgentStatus): boolean => status === "done" && workedSinceFinish;

/**
 * 0.53: candi's own toasts arrive as `host.notify` with `source: "candi"`, `toast`
 * (`finished` / `needs_attention` / `info`) and the `pane` it is about. What one says about an agent:
 * the agent whose pane it names and the toast kind, or null (another source, no pane, no agent).
 * The pane is candi's bare id (`w1:p2`); the store's may be session-qualified (`s/w1:p2`).
 */
export function candiAgentToast(e: JgEvent, agents: readonly { name: string; pane?: unknown }[]): { agent: string; toast: string } | null {
  if (e.type !== "host" || e.what !== "notify") return null;
  const raw = e.raw ?? {};
  if (raw.source !== "candi" || typeof raw.toast !== "string" || typeof raw.pane !== "string" || !raw.pane) return null;
  const pane = raw.pane;
  const a = agents.find((x) => typeof x.pane === "string" && (x.pane === pane || x.pane.endsWith(`/${pane}`)));
  return a ? { agent: a.name, toast: raw.toast } : null;
}

/** The stack lays toasts out a toast's height (at most) plus a gap apart, collapsed too: two
 * toasts never draw on top of each other (v5 real-host round, open item 4). A needs-you toast is
 * one Banner line (about 44pt, capped at TOAST_H); an error toast is a fixed ERROR_TOAST_H box. */
export const TOAST_H = 48;
export const ERROR_TOAST_H = 64;
export const TOAST_GAP = 8;
/** The stack's motion for toasts `h` tall: every layer shown, full width, `h + TOAST_GAP` apart. */
export const stackMotion = (h: number) => ({ collapsedPeek: h + TOAST_GAP, expandedGap: TOAST_GAP, collapsedScaleStep: 0, collapsedVisible: TOAST_MAX });

export interface AppToast {
  id: number;
  agent: string;
  title: string;
  /** Needs you = amber (attention), finished = blue (info). Never red: red is for failures. */
  tone: BannerTone;
}

/**
 * Whether the views on screen already show `agent`'s needs-you item, so its toast only covers
 * them: the Inbox lists every needs-you item; the Board's trust banner names the agents on the
 * trust dialog.
 */
export function shownOnScreen(agent: string, shown: readonly NavItem[], trustWaiting: readonly string[]): boolean {
  return shown.some((i) => i.kind === "view" && (i.view === "inbox" || (i.view === "board" && trustWaiting.includes(agent))));
}

/** The toasts after `fresh` arrive: one per agent (the newest), needs-you toasts the screen already
 * shows left out (`redundant`), at most TOAST_MAX, newest kept. */
export function nextToasts(cur: readonly AppToast[], fresh: readonly AppToast[], redundant: (t: AppToast) => boolean = () => false): AppToast[] {
  const keep = cur.filter((t) => !fresh.some((f) => f.agent === t.agent));
  return [...keep, ...fresh].filter((t) => !(t.tone === "amber" && redundant(t))).slice(-TOAST_MAX);
}

/** Badge counts the shell shows: needs you and finished (unread). */
export const toastCounts = (store: Store) => inboxCounts(store);

let seq = 0;

/** The app toasts' state and actions, shared by the views that draw them (AppToastStack, AppToastBand). */
export interface AppToastsModel {
  toasts: () => readonly AppToast[];
  dismiss: (id: number) => void;
  /** Dismisses the toast and shows its agent's pane view. */
  openAgent: (t: AppToast) => void;
  /** Escape on the stack: the newest toast goes. */
  cancelLast: () => void;
}

/** The toasts' state; owns the status observer. Create it once per shell (in a component body). */
export function createAppToasts(props: { store: Store; shell: ShellApi; shown?: () => readonly NavItem[] }): AppToastsModel {
  const store = props.store;
  const toasts = signal<AppToast[]>([]);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  cleanup(() => timers.forEach(clearTimeout));
  const dismiss = (id: number) => toasts.set(toasts().filter((t) => t.id !== id));
  /** A needs-you toast whose item the Inbox / Board on screen already shows. */
  const redundant = (t: AppToast) =>
    shownOnScreen(t.agent, props.shown?.() ?? [], (store.trustWaiting?.() ?? []).map((v) => v.name));

  // The screen comes to show a toast's item (the Inbox opened, a trust banner appeared): it goes.
  effect(() => {
    const cur = toasts();
    if (cur.length === 0) return;
    if (!cur.some((t) => t.tone === "amber" && redundant(t))) return;
    // Written outside the observing run so the graph does not re-run from inside it.
    queueMicrotask(() => untracked(() => toasts.set(toasts().filter((t) => !(t.tone === "amber" && redundant(t))))));
  });

  /** Shows `fresh` toasts (newest kept) and dismisses each after TOAST_MS. */
  const raise = (fresh: AppToast[]) => {
    // Written outside the observing run so the graph does not re-run from inside it.
    queueMicrotask(() => toasts.set(nextToasts(toasts(), fresh, redundant)));
    for (const t of fresh) {
      const h = setTimeout(() => {
        timers.delete(h);
        dismiss(t.id);
      }, TOAST_MS);
      timers.add(h);
    }
  };

  /** 0.53: the host relays candi's own agent toasts (host.notify, source candi). Once one came, the
   * finished toasts are candi's (it saw the agent finish) and the status guess below stops raising
   * them; an older host, or candi with its toasts off, keeps the guess. Needs-you toasts stay on the
   * host's agent state either way (it knows stacked prompts and the prompt's kind). */
  let candiToasts = false;
  const stopEvents = store.onEvents(
    (events) => {
      const agents = untracked(() => store.agents());
      const fresh: AppToast[] = [];
      for (const e of events) {
        const c = candiAgentToast(e, agents);
        if (!c || (c.toast !== "finished" && c.toast !== "needs_attention")) continue;
        candiToasts = true;
        if (c.toast !== "finished") continue;
        const pane = untracked(() => paneOf(store, c.agent));
        if (pane && untracked(() => store.visiblePanes()).includes(pane.id)) continue; // already on screen
        fresh.push({ id: ++seq, agent: c.agent, title: `${c.agent} finished`, tone: "blue" });
      }
      if (fresh.length) raise(fresh);
    },
    { replay: false }, // a toast from before this stack mounted is old news
  );
  cleanup(() => void stopEvents());

  /** Agents seen working since this stack mounted (since connect) and since their last finish. */
  const worked = new Set<string>();
  effect(() => {
    store.agents();
    store.panes();
    const changed = observeStatuses(store).filter((c) => isNeedsYou(c.status) || (!candiToasts && isRealFinish(worked.has(c.name), c.status)));
    for (const a of untracked(() => store.agents())) {
      const st = untracked(() => resolveAgentStatus(paneOf(store, a), a.status));
      if (st === "working") worked.add(a.name);
      else if (st === "done" || st === "idle") worked.delete(a.name);
    }
    if (changed.length === 0) return;
    untracked(() => {
      const visible = store.visiblePanes();
      const fresh: AppToast[] = [];
      for (const c of changed) {
        const pane = paneOf(store, c.name);
        if (pane && visible.includes(pane.id)) continue; // already on screen
        const needs = isNeedsYou(c.status);
        fresh.push({
          id: ++seq,
          agent: c.name,
          title: needs ? `${c.name} needs you` : `${c.name} finished`,
          tone: needs ? "amber" : "blue",
        });
      }
      if (fresh.length === 0) return;
      raise(fresh);
    });
  });

  const openAgent = (t: AppToast) => {
    dismiss(t.id);
    props.shell.open(
      {
        kind: "agent",
        name: t.agent,
        pane: paneOf(store, t.agent)?.id ?? null,
        project: currentProjectName(store),
        machine: store.conn().machine,
      },
      "pin",
    );
  };
  return { toasts, dismiss, openAgent, cancelLast: () => toasts.set(toasts().slice(0, -1)) };
}

/** One toast's v3 Banner in the UI font: title, amber "Needs you" pill (unless `narrow`), Open and close at the right. */
function ToastBanner(props: { model: AppToastsModel; toast: AppToast; narrow?: boolean }) {
  const t = () => props.toast;
  return (
    <Banner
      testID={`app-toast-${t().agent}-body`}
      title={t().title}
      tone={t().tone}
      onPress={() => props.model.openAgent(t())}
      actions={
        <>
          <If when={t().tone === "amber" && !props.narrow}>
            <Pill label="Needs you" tone="amber" />
          </If>
          <ActionButton testID={`app-toast-${t().agent}-open`} label="Open" size="sm" kind={t().tone === "amber" ? "attention" : "neutral"} onPress={() => props.model.openAgent(t())} />
          <IconButton testID={`app-toast-${t().agent}-close`} icon="close" tone="muted" label="Dismiss" size="sm" onPress={() => props.model.dismiss(t().id)} />
        </>
      }
    />
  );
}

/**
 * The floating toast stack. `sidebar`: inside the desktop sidebar panel (its parent must be
 * `relative`), TOAST_INSET from its edges and TOAST_BOTTOM above the panel's bottom, so its width
 * follows the live sidebar width. `mobile`: at the top, under the header.
 */
export function AppToastStack(props: { model: AppToastsModel; placement: "sidebar" | "mobile" }) {
  const m = props.model;
  const mobile = () => props.placement === "mobile";
  return (
    <If when={m.toasts().length > 0}>
      <ToastStack
        testID="app-toasts"
        placement={mobile() ? "topCenter" : "bottomLeft"}
        motion={stackMotion(TOAST_H)}
        onCancel={m.cancelLast}
        style={mobile() ? undefined : { bottom: TOAST_BOTTOM, left: TOAST_INSET, right: TOAST_INSET }}
        class={`absolute ${mobile() ? "top-14 left-3 right-3" : ""}`}
      >
        <Each of={m.toasts()}>
          {(t) => (
            <BaseToast
              testID={`app-toast-${t().agent}`}
              accessibilityLabel={t().title}
              swipeDirection={mobile() ? "up" : "left"}
              onDismissRequest={() => m.dismiss(t().id)}
              class={`flex-col overflow-hidden bg-background ${V3_RADIUS.row}`}
              style={{ maxHeight: TOAST_H }}
            >
              <ToastBanner model={m} toast={t()} narrow={!mobile()} />
            </BaseToast>
          )}
        </Each>
      </ToastStack>
    </If>
  );
}

/** With no docked sidebar (desktop with it hidden, tablet): the toasts as a band at the top of the
 * main area, in the layout flow, so they cover no control (the view moves down while they show). */
export function AppToastBand(props: { model: AppToastsModel; /** Leave room for the Show sidebar button at the main area's top left. */ clearLeft?: boolean }) {
  const m = props.model;
  return (
    <If when={m.toasts().length > 0}>
      <View testID="app-toasts" accessibilityLabel="Notifications" class={`flex-col gap-1 border-b border-hairline bg-background py-1 pr-2 ${props.clearLeft ? "pl-11" : "pl-2"}`}>
        <Each of={m.toasts()}>
          {(t) => (
            <View testID={`app-toast-${t().agent}`} accessibilityLabel={t().title} class="flex-col">
              <ToastBanner model={m} toast={t()} />
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

// ---------------------------------------------------------------- errors

/** The most characters an error toast draws: a host error can carry a list of hundreds of
 * method names (serde's "unknown variant … expected one of …"), which filled the window. */
export const ERROR_TOAST_CHARS = 240;

/** An error toast's text, cut at ERROR_TOAST_CHARS with an ellipsis. */
export const clipToast = (text: string): string => (text.length > ERROR_TOAST_CHARS ? `${text.slice(0, ERROR_TOAST_CHARS - 1).trimEnd()}…` : text);

/** How long an error toast stays (ms), and how many show at once. */
export const ERROR_TOAST_MS = 8000;
export const ERROR_TOAST_MAX = 3;

export interface ErrorToast {
  id: number;
  /** errorText() of the error: what shows, and the dedupe key. */
  text: string;
  /** Runs the failed action again (a team that wasn't running); null: no Retry button. */
  retry: (() => Promise<unknown>) | null;
}

/**
 * store.lastError as an error toast on every screen. The same text again
 * restarts its toast's timer instead of stacking a copy. Dismissing a toast
 * (by hand or on timeout) clears lastError when it still says that error, so
 * the next failure, even an identical one, raises a toast again.
 */
export function ErrorToasts(props: { store: Store; shell: ShellApi }) {
  const store = props.store;
  const toasts = signal<ErrorToast[]>([]);
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  cleanup(() => timers.forEach(clearTimeout));

  const dismiss = (id: number) => {
    const t = toasts().find((x) => x.id === id);
    const h = timers.get(id);
    if (h) clearTimeout(h);
    timers.delete(id);
    toasts.set(toasts().filter((x) => x.id !== id));
    const err = store.lastError();
    if (t && err && errorText(err) === t.text) store.clearError();
  };
  const arm = (id: number) => {
    const old = timers.get(id);
    if (old) clearTimeout(old);
    timers.set(id, setTimeout(() => dismiss(id), ERROR_TOAST_MS));
  };

  effect(() => {
    const err = store.lastError();
    if (!err) return;
    const text = errorText(err);
    if (!text) return;
    // Written outside the observing run so the graph does not re-run from inside it.
    queueMicrotask(() =>
      untracked(() => {
        const same = toasts().find((t) => t.text === text);
        if (same) return arm(same.id);
        // A team that isn't running may be up again soon: offer to run the action again.
        const again = store.lastRetry();
        const t: ErrorToast = { id: ++seq, text, retry: again && isTeamNotRunning(err) ? again : null };
        for (const old of toasts().slice(0, -(ERROR_TOAST_MAX - 1))) dismiss(old.id);
        toasts.set([...toasts(), t]);
        arm(t.id);
      }),
    );
  });

  const mobile = () => props.shell.layout() === "mobile";
  return (
    <If when={toasts().length > 0}>
      <ToastStack
        testID="error-toasts"
        placement={mobile() ? "bottomCenter" : "bottomRight"}
        motion={stackMotion(ERROR_TOAST_H)}
        onCancel={() => {
          const last = toasts()[toasts().length - 1];
          if (last) dismiss(last.id);
        }}
        // Mobile: above the bottom tab bar (and the home indicator).
        style={mobile() ? { marginBottom: "env(safe-area-inset-bottom)" } : undefined}
        class={`absolute ${mobile() ? "bottom-18 left-3 right-3" : "bottom-8 right-3 w-80"}`}
      >
        <Each of={toasts()}>
          {(t) => (
            <BaseToast
              testID={`error-toast-${t().id}`}
              accessibilityLabel={`Error: ${t().text}`}
              swipeDirection={mobile() ? "down" : "right"}
              onDismissRequest={() => dismiss(t().id)}
              class={`flex-row items-center gap-2 overflow-hidden rounded-(--radius) border bg-popover px-3 shadow-md ${TONE_BORDER.error}`}
              style={{ height: ERROR_TOAST_H }}
            >
              <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT.error}`}>✖</Text>
              <Text testID={`error-toast-${t().id}-text`} class={`flex-1 line-clamp-2 font-mono ${TEXT_SIZE.sm} text-popover-foreground`}>{clipToast(t().text)}</Text>
              <If when={t().retry !== null}>
                <ActionButton
                  testID={`error-toast-${t().id}-retry`}
                  label="Retry"
                  kind="ghost"
                  size="sm"
                  onPress={() => {
                    const again = t().retry;
                    dismiss(t().id);
                    void again?.().catch(() => undefined);
                  }}
                />
              </If>
              <IconButton testID={`error-toast-${t().id}-close`} icon="✕" label="Dismiss error" size="sm" onPress={() => dismiss(t().id)} />
            </BaseToast>
          )}
        </Each>
      </ToastStack>
    </If>
  );
}

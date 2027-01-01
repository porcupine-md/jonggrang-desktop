// App-level toasts (docs/design/README.md §4.8): an agent that starts needing
// you or finishes raises a toast on every screen, desktop and mobile. Pressing
// the toast (or Open) shows that agent's pane view. Needs-you toasts are amber
// (v3 Banner + Pill, UI font); red stays for the error toasts below.
import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { Toast as BaseToast, ToastStack } from "nsh/base";
import type { Store } from "../store";
import type { ShellApi } from "../screens";
import { inboxCounts, isNeedsYou, observeStatuses, paneOf } from "../screens/inbox/model";
import { ActionButton, Banner, IconButton, Pill, TEXT_SIZE, TONE_BORDER, TONE_TEXT, V3_RADIUS, type BannerTone } from "../ui";
import { errorText, isTeamNotRunning } from "../ui/errors";
import { currentProjectName } from "./status";

/** How long a toast stays (ms), and how many show at once (§4.8). */
export const TOAST_MS = 6000;
export const TOAST_MAX = 3;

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

/** Badge counts the shell shows: needs you and finished (unread). */
export const toastCounts = (store: Store) => inboxCounts(store);

let seq = 0;

/** The toast stack over the whole shell; owns the status observer. */
export function AppToasts(props: { store: Store; shell: ShellApi }) {
  const store = props.store;
  const toasts = signal<AppToast[]>([]);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  cleanup(() => timers.forEach(clearTimeout));
  const dismiss = (id: number) => toasts.set(toasts().filter((t) => t.id !== id));

  effect(() => {
    store.agents();
    store.panes();
    const changed = observeStatuses(store);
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
      // Written outside the observing run so the graph does not re-run from inside it.
      queueMicrotask(() => {
        const keep = toasts().filter((t) => !fresh.some((f) => f.agent === t.agent));
        toasts.set([...keep, ...fresh].slice(-TOAST_MAX));
      });
      for (const t of fresh) {
        const h = setTimeout(() => {
          timers.delete(h);
          dismiss(t.id);
        }, TOAST_MS);
        timers.add(h);
      }
    });
  });

  const mobile = () => props.shell.layout() === "mobile";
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

  return (
    <If when={toasts().length > 0}>
      <ToastStack
        testID="app-toasts"
        placement={mobile() ? "topCenter" : "topRight"}
        motion={stackMotion(TOAST_H)}
        onCancel={() => toasts.set(toasts().slice(0, -1))}
        class={`absolute ${mobile() ? "top-14 left-3 right-3" : "top-12 right-3 w-80"}`}
      >
        <Each of={toasts()}>
          {(t) => (
            <BaseToast
              testID={`app-toast-${t().agent}`}
              accessibilityLabel={t().title}
              swipeDirection={mobile() ? "up" : "right"}
              onDismissRequest={() => dismiss(t().id)}
              class={`flex-col overflow-hidden bg-background ${V3_RADIUS.row}`}
              style={{ maxHeight: TOAST_H }}
            >
              {/* v3 Banner in the UI font: amber "Needs you" pill + title, Open and close at the right. */}
              <Banner
                testID={`app-toast-${t().agent}-body`}
                title={t().title}
                tone={t().tone}
                onPress={() => openAgent(t())}
                actions={
                  <>
                    <If when={t().tone === "amber"}>
                      <Pill label="Needs you" tone="amber" />
                    </If>
                    <ActionButton testID={`app-toast-${t().agent}-open`} label="Open" size="sm" kind={t().tone === "amber" ? "attention" : "neutral"} onPress={() => openAgent(t())} />
                    <IconButton testID={`app-toast-${t().agent}-close`} icon="close" tone="muted" label="Dismiss" size="sm" onPress={() => dismiss(t().id)} />
                  </>
                }
              />
            </BaseToast>
          )}
        </Each>
      </ToastStack>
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

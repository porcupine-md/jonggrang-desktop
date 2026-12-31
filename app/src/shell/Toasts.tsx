// App-level toasts (docs/design/README.md §4.8): an agent that starts needing
// you or finishes raises a toast on every screen, desktop and mobile. Pressing
// the toast (or Open) shows that agent's pane view.
import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, Toast as BaseToast, ToastStack } from "nsh/base";
import type { Store } from "../store";
import type { ShellApi } from "../screens";
import { inboxCounts, isNeedsYou, observeStatuses, paneOf } from "../screens/inbox/model";
import { Button, TEXT_SIZE, TONE_BORDER, TONE_TEXT, type Tone } from "../ui";
import { currentProjectName } from "./status";

/** How long a toast stays (ms), and how many show at once (§4.8). */
export const TOAST_MS = 6000;
export const TOAST_MAX = 3;

export interface AppToast {
  id: number;
  agent: string;
  title: string;
  glyph: string;
  tone: Tone;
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
          glyph: needs ? "●" : "✔",
          tone: needs ? "error" : "ok",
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
              class={`flex-row items-center gap-2 rounded-(--radius) border bg-popover p-3 shadow-md ${TONE_BORDER[t().tone]}`}
            >
              <BaseButton
                testID={`app-toast-${t().agent}-body`}
                accessibilityLabel={`Open ${t().agent}`}
                onPress={() => openAgent(t())}
                class="flex-1 flex-row items-center gap-2"
              >
                <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[t().tone]}`}>{t().glyph}</Text>
                <Text class={`flex-1 font-mono ${TEXT_SIZE.sm} font-semibold text-popover-foreground`}>{t().title}</Text>
              </BaseButton>
              <View class="flex-row items-center gap-1">
                <Button testID={`app-toast-${t().agent}-open`} label="Open" size="sm" variant="outline" onPress={() => openAgent(t())} />
                <Button testID={`app-toast-${t().agent}-close`} label="×" size="sm" variant="ghost" onPress={() => dismiss(t().id)} />
              </View>
            </BaseToast>
          )}
        </Each>
      </ToastStack>
    </If>
  );
}

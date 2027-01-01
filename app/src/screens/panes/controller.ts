// State and actions of one agent/shell pane view, shared by the desktop agent
// view and the mobile live pane. Watches the pane's live stream while a view
// that draws it is attached (`attach`; pane_read polling on a 0.47 host,
// stream.ts), marks it visible and seen while mounted, and batches
// typed text: special keys go out at once via pane_keys (names from
// key_names), text via pane_send on Enter or after a short pause.
import { computed, effect, signal, untracked } from "nsh";
import type { Store } from "../../store";
import type { NavItem } from "../types";
import {
  agentOf,
  coalesce,
  paneStatus,
  paneConfirm,
  parseTerminalData,
  pasteText,
  typingRefusal,
  resolvePane,
  siblings,
  statusPhrase,
  taskOf,
  type PaneInput,
} from "./model";
import { createPaneFeed } from "./stream";
import { DEFAULT_KEYBAR, type KeyId } from "../../ui";

/** Typed text waits this long for more before it is sent without Enter. */
export const TYPE_FLUSH_MS = 400;
/** Focus mode: typed text is batched only this long (every keystroke goes out almost at once). */
export const FOCUS_FLUSH_MS = 30;
/** Two Esc presses this close together leave focus mode. */
export const ESC_ESC_MS = 350;

/** The pane in focus mode anywhere in the app (the shell's shortcuts may give way while set). */
export const terminalFocus = signal<string | null>(null);

export type PaneController = ReturnType<typeof createPaneController>;

export function createPaneController(store: Store, item: () => NavItem) {
  /** A pane chosen in place (mobile swipe / pane map) over the item's own. */
  const override = signal<string | null>(null);
  const name = computed(() => {
    const it = item();
    return it.kind === "agent" ? it.name : "";
  });
  const pane = computed(() => {
    const list = store.panes();
    const o = override();
    return (o && list.find((p) => p.id === o)) || resolvePane(list, item(), store.projectRoot?.());
  });
  const agent = computed(() => agentOf(store, pane(), name()));
  const isAgent = computed(() => !!pane()?.agent || !!agent());
  const label = computed(() => pane()?.agent?.name ?? agent()?.name ?? pane()?.title ?? name());
  const task = computed(() => (isAgent() ? taskOf(store.tasks(), label()) : null));
  const status = computed(() => paneStatus(pane(), agent()));
  const phrase = computed(() => statusPhrase(status(), task()));
  const feed = createPaneFeed(store);
  const paneId = computed(() => pane()?.id ?? null);
  const text = computed(() => feed.text());
  /** pane_keys names the host takes (key_names). */
  const keyNames = store.keyNames();
  const validKey = (k: string) => store.isValidKey(k);
  /** The key bar: the default keys the host can name (Ctrl, paste and compose are ours). */
  const keyBar: KeyId[] = DEFAULT_KEYBAR.filter((k) => ["ctrl", "paste", "compose"].includes(k) || keyNames.names.includes(k));
  /** The confirm the pane shows (a `(y/n)` line or a numbered menu), with its answer keys. */
  const confirm = computed(() => paneConfirm(text()));
  const question = computed(() => confirm()?.question ?? null);
  const tabPanes = computed(() => siblings(store.panes(), pane()));
  const canAct = computed(() => store.canAct() && !!pane());
  const approvable = computed(() => task()?.status === "approval");

  /** Views drawing the pane's content (AgentView, LivePane): the feed runs only while one is attached. */
  const viewers = signal(0);

  // Mark visible while mounted (union with the other mounted views): seen, no unread, no toast.
  // Marking reads nothing: the store polls only watched panes.
  effect(() => {
    const id = paneId();
    if (!id) return;
    untracked(() => store.setVisiblePanes([...store.visiblePanes().filter((x) => x !== id), id]));
    return () => untracked(() => store.setVisiblePanes(store.visiblePanes().filter((x) => x !== id)));
  });

  // Stream (or poll) only while a view draws the content (perf C3): the Conversation tab's controller
  // (AgentPanel) and the desktop screen's own one have no terminal, and polling there put 4 reads/s
  // of 400 lines on the serial host, ahead of the user's Allow click.
  effect(() => {
    const id = paneId();
    if (!id || viewers() === 0) return;
    return untracked(() => feed.show(id));
  });

  // Shown → seen (mark_seen on a 0.48 host); again whenever it turns unseen while shown.
  effect(() => {
    const p = pane();
    if (!p?.unseen) return;
    const id = p.id;
    queueMicrotask(() => store.markSeen(id));
  });

  const ignore = () => {}; // errors reach store.lastError (shown as a shell error toast)
  /** Typing goes through `serial`: a candi-confirm refusal shows in the frame's banner
   * (`refused`), so the store raises no toast for it too (checked on a real host: both showed). */
  const SHOWN = { refusalShown: true };
  let buffer = "";
  let timer: number | undefined;
  /** Calls go out one after another, so text and keys reach the pane in the order typed. */
  let chain: Promise<unknown> = Promise.resolve();
  /** Bumped when the host refuses typing: calls queued before that are dropped. */
  let generation = 0;
  const serial = (call: () => Promise<unknown>) => {
    const g = generation;
    chain = chain
      .then(() => (g === generation ? call() : undefined))
      .catch((e: unknown) => {
        const why = g === generation ? typingRefusal(e) : null;
        if (why) refuse(why);
      });
  };

  /** Focus mode: every keystroke goes to the pane (see `setFocused`). */
  const focused = signal(false);
  /** Why the host refused typing into the pane (a candi confirm); cleared when focus mode starts again. */
  const refused = signal<string | null>(null);

  /** The host refused a key or text: stop sending (one refusal, not one per key) and leave focus mode. */
  function refuse(why: string): void {
    generation += 1;
    buffer = "";
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    refused.set(why);
    setFocused(false);
  }
  let lastEsc = 0;

  function flushText(enter: boolean): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const p = pane();
    const t = buffer;
    buffer = "";
    if (!p) return;
    const id = p.id;
    if (t) serial(() => store.paneSend(id, t, enter, SHOWN));
    else if (enter) serial(() => store.paneKeys(id, ["enter"], SHOWN));
  }

  function setFocused(on: boolean): void {
    if (focused() === on) return;
    if (!on && buffer) flushText(false);
    if (on) refused.set(null);
    focused.set(on);
    const id = untracked(paneId);
    if (on) terminalFocus.set(id);
    else if (terminalFocus() === id) terminalFocus.set(null);
    feed.setFast(on);
  }

  /** Sends parsed terminal input: text batched, keys immediately. */
  function send(steps: PaneInput[]): void {
    const p = pane();
    // After a refusal, input is dropped until the user types in focus mode again or dismisses it.
    if (!p || !store.canAct() || refused()) return;
    const id = p.id;
    const wait = focused() ? FOCUS_FLUSH_MS : TYPE_FLUSH_MS;
    for (const s of coalesce(steps)) {
      if ("text" in s) {
        buffer += s.text;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => flushText(false), wait);
      } else if (s.key === "enter" && !focused()) flushText(true);
      else {
        if (buffer) flushText(false);
        if (focused() && s.key === "esc") {
          const now = Date.now();
          if (now - lastEsc < ESC_ESC_MS) {
            lastEsc = 0;
            setFocused(false);
            continue;
          }
          lastEsc = now;
        }
        serial(() => store.paneKeys(id, [s.key], SHOWN));
      }
    }
  }

  return {
    override,
    pane,
    agent,
    isAgent,
    label,
    task,
    status,
    phrase,
    text,
    feed,
    /** A view that draws the pane (terminal) calls this while mounted: the feed streams or polls
     * only then. Returns the detach. */
    attach: (): (() => void) => {
      viewers.set(untracked(viewers) + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        viewers.set(untracked(viewers) - 1);
      };
    },
    keyBar,
    confirm,
    question,
    tabPanes,
    canAct,
    approvable,
    /** What the Terminal reports (`onData`). */
    onData: (data: string) => send(parseTerminalData(data, validKey)),
    /** A named key (key bar, Esc button). */
    key: (k: string) => send(validKey(k) ? [{ key: k }] : []),
    /** A paste: literal text, not followed by Enter; multi-line goes bracketed (`pasteText`). */
    typeText: (t: string) => {
      const p = pane();
      if (p && t && store.canAct() && !refused()) {
        const id = p.id;
        serial(() => store.paneSend(id, pasteText(t), false, SHOWN));
      }
    },
    esc: () => {
      const p = pane();
      if (p) store.paneKeys(p.id, ["esc"]).catch(ignore);
    },
    /** Answers the pane's confirm: true = yes, false = no, "always" = don't ask again. */
    answer: (choice: boolean | "always") => {
      const p = pane();
      const cf = confirm();
      if (!p || !cf) return;
      const key = choice === "always" ? cf.always?.key : choice ? cf.yes : cf.no;
      if (key) store.paneKeys(p.id, [key]).catch(ignore);
    },
    approve: () => {
      const t = task();
      if (t) store.reviewApprove(t.id).catch(ignore);
    },
    /** Composer: agent_prompt for agents, pane_send + Enter for shells.
     *  False when there is nothing to send; a host error rejects (shown by the composer). */
    prompt: async (body: string): Promise<boolean> => {
      const p = pane();
      const t = body.trim();
      if (!p || !t) return false;
      if (isAgent()) await store.agentPrompt(label(), t);
      else await store.paneSend(p.id, t, true);
      return true;
    },
    restart: () => store.agentRestart(label()).catch(ignore),
    /** Rejects on a host error: the confirm dialog shows it. */
    stop: () => store.agentStop(label()),
    zoom: () => {
      const p = pane();
      if (p) store.paneZoom(p.id, "toggle").catch(ignore);
    },
    /** Moves to the previous / next pane of the host tab (mobile swipe). */
    step: (delta: number) => {
      const list = tabPanes();
      const cur = pane();
      if (list.length < 2 || !cur) return;
      const i = list.findIndex((p) => p.id === cur.id);
      override.set(list[(i + delta + list.length) % list.length].id);
    },
    /** Focus mode: keys go to the pane, the screen is read fast, the grid is drawn 1:1. */
    focused,
    setFocused,
    /** Why the host refused typing (focus mode stopped), or null. */
    refused,
    dismissRefused: () => refused.set(null),
    /** Sends named keys now, in order (focus mode's bindings: ctrl/alt + key the app would take). */
    keys: (names: string[]) => send(names.filter(validKey).map((key) => ({ key }))),
    dispose: () => {
      if (buffer) flushText(false);
      setFocused(false);
    },
  };
}

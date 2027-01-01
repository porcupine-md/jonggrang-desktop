// Context menus (§5.8) for agents, shell panes, projects and machines: the
// entries for a NavItem and what each does. Read-only mode hides every action
// that changes the host; items with no API behind them are left out.
import { Clipboard } from "nsh";
import { AlertDialog } from "nsh/base";
import type { Store } from "../../store";
import { parseError, type ConfirmSpec, type MenuEntry } from "../../ui";
import type { NavItem, ShellApi } from "../types";
import { projectName, shellName } from "./status";

export interface MenuContext {
  store: Store;
  shell: ShellApi;
  /** Shows a ConfirmDialog (Close shell). Omitted: that entry is left out. */
  confirm?: (spec: ConfirmSpec) => void;
}

/** The palette and sidebar "New shell" label: names the machine the shell opens on. */
export const newShellLabel = (store: Store): string => `New shell on ${store.conn().machine ?? "this machine"}`;

/** Whether "New shell" can run: connected, the device may act, the host has pane_split or tab_create. */
export const canNewShell = (store: Store): boolean =>
  store.online() && store.canAct() && (store.supports("pane_split") || store.supports("tab_create"));

/**
 * "New shell": a plain shell in the open project's candi space (store.newShell), then opens its
 * pane like a shell row (terminal-tty shows a non-agent pane as a framed terminal). Errors land in
 * store.lastError.
 */
export async function openNewShell(ctx: MenuContext): Promise<void> {
  const { store, shell } = ctx;
  const pane = await store.newShell().catch(() => null);
  if (!pane) return;
  const name = shellName(store, pane);
  shell.open({ kind: "agent", name, pane, project: projectName(store), machine: store.conn().machine }, "pin");
}

/**
 * What the Close shell dialog says when the host refused pane_close for want of a candi confirm,
 * in the app's words (the terminal's banner says the same for typing), or null for any other
 * error. The host's own text ("pane_close denied: nobody attached to confirm (no candi client …")
 * never shows.
 */
export function closeRefusal(e: unknown, pane: string | null | undefined): string | null {
  const { code, raw } = parseError(e);
  if (code === "confirm_nobody" || /nobody attached to confirm/i.test(raw)) {
    const i = pane ? pane.lastIndexOf("/") : -1;
    const attach = pane && i > 0 ? `run \`jonggrang attach --session ${pane.slice(0, i)}\`` : "run `jonggrang attach` in the project's folder";
    return `Closing a shell needs your OK in candi on the host, and no candi is attached there. On the host ${attach}, then press Close shell again and press a (allow this kind) when candi asks.`;
  }
  if (code === "confirm_timeout" || /waiting for the user's confirm/i.test(raw)) return "Closing a shell needs your OK in candi on the host: nobody answered it in time.";
  if (code === "confirm_denied" || /denied by the user/i.test(raw)) return "Closing this shell was denied on the host (candi confirm).";
  return null;
}

/** The Close shell confirm: pane_close; a refusal stays in the dialog, in app wording. */
export function closeShellSpec(store: Store, item: NavItem & { kind: "agent" }): ConfirmSpec {
  return {
    title: `Close ${item.name}?`,
    message: "Closes the shell pane on the host and ends what runs in it.",
    confirmLabel: "Close shell",
    destructive: true,
    run: () =>
      store.paneClose(item.pane!).catch((e: unknown) => {
        const why = closeRefusal(e, item.pane);
        throw why ? new Error(why) : e;
      }),
  };
}

const sep = (e: MenuEntry): MenuEntry => ({ ...e, separator: true });

/** The task awaiting approval / assigned to `agent`. */
const agentTask = (store: Store, agent: string) => store.tasks().find((t) => t.assignee === agent && t.status !== "done" && t.status !== "cancelled");

/** Whether an "agent" item is a shell pane (no agent of that name on the board). */
export function isShell(store: Store, item: NavItem): boolean {
  return item.kind === "agent" && !store.agents().some((a) => a.name === item.name);
}

export function menuEntries(ctx: MenuContext, item: NavItem): MenuEntry[] {
  const { store } = ctx;
  const act = store.canAct();
  switch (item.kind) {
    case "agent": {
      if (isShell(store, item)) {
        return [
          { id: "open", label: "Open" },
          { id: "split", label: "Open as Split" },
          ...(item.pane ? [sep({ id: "copy-pane", label: "Copy Pane ID" })] : []),
          ...(item.pane && act && ctx.confirm && store.supports("pane_close") ? [sep({ id: "close-shell", label: "Close Shell…", destructive: true })] : []),
        ];
      }
      const task = agentTask(store, item.name);
      const out: MenuEntry[] = [
        { id: "open", label: "Open" },
        { id: "tab", label: "Open in New Tab" },
        { id: "split", label: "Open as Split" },
        { id: "inspect", label: "Show in Inspector" },
      ];
      if (act) {
        const first = out.length;
        if (item.pane) out.push({ id: "esc", label: "Send Esc" });
        if (task?.status === "approval") out.push({ id: "approve", label: `Approve ${task.id}` });
        out.push({ id: "restart", label: "Restart" }, { id: "stop", label: "Stop…", destructive: true });
        out[first] = sep(out[first]);
      }
      const tail: MenuEntry[] = [];
      if (task) tail.push({ id: "task", label: `Open Task ${task.id}` }, { id: "changes", label: "Show Changes" });
      if (item.pane) tail.push({ id: "copy-pane", label: "Copy Pane ID" });
      if (tail.length) tail[0] = sep(tail[0]);
      return [...out, ...tail];
    }
    case "project":
      return [
        { id: "board", label: "Open Board" },
        { id: "files", label: "Open Files" },
        { id: "memory", label: "Open Memory" },
        sep({ id: "reveal", label: "Reveal in Machine Page" }),
      ];
    case "machine": {
      const connected = store.conn().machine === item.name;
      const out: MenuEntry[] = [{ id: "open", label: "Open Machine Page" }];
      if (connected) out.push(sep({ id: "reconnect", label: "Reconnect" }), { id: "disconnect", label: "Disconnect" });
      else out.push(sep({ id: "connect", label: "Connect" }));
      out.push(sep({ id: "forget", label: "Forget…", destructive: true }));
      return out;
    }
    case "view":
      return [
        { id: "open", label: "Open" },
        { id: "tab", label: "Open in New Tab" },
      ];
  }
}

async function confirm(title: string, description: string, action: string): Promise<boolean> {
  try {
    const r = await AlertDialog.show({
      title,
      description,
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "ok", label: action, role: "destructive" },
      ],
    });
    return r.action === "ok";
  } catch {
    return false;
  }
}

/** Runs entry `id` of `item`'s menu. Errors land in store.lastError (the store's actions set it). */
export async function runMenu(ctx: MenuContext, item: NavItem, id: string): Promise<void> {
  const { store, shell } = ctx;
  const quiet = (p: Promise<unknown>) => p.then(() => {}, () => {});
  const project = projectName(store);
  switch (id) {
    case "open":
      return shell.open(item, "pin");
    case "tab":
      return shell.open(item, "tab");
    case "split":
      return shell.open(item, "split");
    case "inspect":
      return shell.inspect(item);
    case "copy-pane":
      if (item.kind === "agent" && item.pane) await quiet(Clipboard.writeText(item.pane));
      return;
  }
  if (item.kind === "agent" && id === "close-shell") {
    if (item.pane) ctx.confirm?.(closeShellSpec(store, item));
    return;
  }
  if (item.kind === "agent") {
    const task = agentTask(store, item.name);
    switch (id) {
      case "esc":
        if (item.pane) await quiet(store.paneKeys(item.pane, ["esc"]));
        return;
      case "approve":
        if (task) await quiet(store.reviewApprove(task.id));
        return;
      case "restart":
        return quiet(store.agentRestart(item.name));
      case "stop": {
        const what = task ? ` It is working on ${task.id} and loses its context.` : "";
        if (await confirm(`Stop ${item.name}?`, `Stop ${item.name}?${what}`, "Stop")) await quiet(store.agentStop(item.name));
        return;
      }
      case "task":
        if (task) {
          shell.open({ kind: "view", view: "board", project }, "pin");
          await quiet(store.openTask(task.id));
        }
        return;
      case "changes":
        return shell.open({ kind: "view", view: "files", project }, "pin");
    }
  }
  if (item.kind === "project") {
    switch (id) {
      case "board":
      case "files":
      case "memory":
        return shell.open({ kind: "view", view: id, project: item.name }, "pin");
      case "reveal":
        return shell.open(item.machine ? { kind: "machine", name: item.machine } : item, "pin");
    }
  }
  if (item.kind === "machine") {
    switch (id) {
      case "connect":
        return quiet(store.connect(item.name));
      case "reconnect":
        return store.reconnect();
      case "disconnect":
        return store.disconnect();
      case "forget":
        if (await confirm(`Forget ${item.name}?`, `This device will need a new pairing ticket to reach ${item.name} again.`, "Forget"))
          await quiet(store.forget(item.name));
        return;
    }
  }
}

// Session create / rename / kill as ConfirmDialog specs, shared by the machine
// page and the sessions switcher (overlays/SessionsSwitcher.tsx). Each action
// reloads the session list when it succeeds; a refusal stays in the dialog.
import type { Store } from "../../store";
import type { ConfirmSpec } from "../../ui";
import { validSessionName } from "./model";

/** Whether the host lets this device manage sessions (mode and 0.48 tools). */
export function canManageSessions(store: Store): boolean {
  return store.online() && store.canAct() && store.supports("session_create");
}

const checked = (name: string): string => {
  const n = name.trim();
  if (!validSessionName(n)) throw new Error("Use letters, digits, - and _ for a session name.");
  return n;
};

export function createSessionSpec(store: Store): ConfirmSpec {
  return {
    title: "New session",
    message: "Starts an empty candi session on the host.",
    confirmLabel: "Create",
    fields: [{ id: "name", label: "Name", placeholder: "work", required: true }],
    run: async (v) => {
      await store.sessionCreate(checked(v.name));
      await store.loadSessions();
    },
  };
}

export function renameSessionSpec(store: Store, session: string): ConfirmSpec {
  return {
    title: `Rename session ${session}`,
    confirmLabel: "Rename",
    fields: [{ id: "name", label: "New name", value: session, required: true }],
    run: async (v) => {
      const n = checked(v.name);
      if (n !== session) await store.sessionRename(session, n);
      await store.loadSessions();
    },
  };
}

export function killSessionSpec(store: Store, session: string): ConfirmSpec {
  return {
    title: `Kill session ${session}?`,
    message: `Stops session ${session} and every pane and agent in it. The host asks its user to confirm first.`,
    confirmLabel: "Kill",
    destructive: true,
    run: async () => {
      await store.sessionKill(session);
      await store.loadSessions();
    },
  };
}

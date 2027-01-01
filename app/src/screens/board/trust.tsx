// v6 F3: the board's trust banner, above the lanes of the kanban, its list view and the phone
// list. Agents on Claude Code's trust dialog; Trust all sends each its own dialog's trust key.
// Agents it could not trust stay in the banner and are named in the shell's error toast.
import { View } from "nsh";
import type { Store } from "../../store";
import { TrustAllBanner } from "../agent/ApprovalCard";

/** The error toast after Trust all: "Couldn't trust worker-1: <error> · lead: <error>" (null when none failed). */
export function trustFailureText(failed: readonly { agent: string; error: string }[]): string | null {
  if (failed.length === 0) return null;
  return `Couldn't trust ${failed.map((f) => `${f.agent}: ${f.error}`).join(" · ")}`;
}

/** Trust all for the board: the failed list goes to `store.lastError` (the shell's error toast). */
export async function trustAllFromBoard(store: Store): Promise<void> {
  try {
    const r = await store.trustAll();
    const text = trustFailureText(r.failed);
    if (text) store.lastError.set(text);
  } catch (e) {
    store.lastError.set(`Couldn't trust: ${String(e)}`);
  }
}

/** The banner row over the board's lanes; nothing while no agent waits on a trust dialog. */
export function BoardTrustBanner(props: { store: Store; class?: string }) {
  const store = props.store;
  const names = () => store.trustWaiting().map((v) => v.name);
  return (
    <If when={names().length > 0}>
      <View testID="board-trust" class={props.class ?? "flex-col px-4 pt-3"}>
        <TrustAllBanner agents={names()} canAct={store.canAct()} onTrustAll={() => void trustAllFromBoard(store)} />
      </View>
    </If>
  );
}

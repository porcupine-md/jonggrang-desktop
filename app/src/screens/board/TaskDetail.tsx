// Task detail (README §5.3 inspector / §6.3 sheet): status, assignee, deps,
// goal, paths, leases, gate, note, the changeset on demand, and the footer
// actions by status. Gate output is not in the API (G7): not shown.
import { effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { Store, TaskDetail as Detail } from "../../store";
import { Button, Mono, TaskCard, TASK_STATUS, TEXT_SIZE } from "../../ui";
import type { ActionSpec } from "./ActionDialog";
import * as A from "./actions";
import { taskStatus } from "./model";

export interface TaskDetailProps {
  store: Store;
  id: string;
  /** Opens an action dialog. */
  onAction: (spec: ActionSpec) => void;
  onOpenAgent: (name: string) => void;
  onSelectTask: (id: string) => void;
  /** Touch sizes (mobile sheet). */
  touch?: boolean;
}

export function TaskDetail(props: TaskDetailProps) {
  // The changeset, keyed by task so a new selection starts without one.
  const loaded = signal<{ id: string; text?: string; error?: string } | null>(null);
  const diff = () => (loaded()?.id === props.id ? loaded()!.text ?? null : null);
  const diffError = () => (loaded()?.id === props.id ? loaded()!.error ?? null : null);

  // Load the detail when the id changes; the store re-fetches it on task events.
  effect(() => {
    const id = props.id;
    untracked(() => props.store.openTask(id).catch(() => undefined));
  });

  const summary = () => props.store.tasks().find((t) => t.id === props.id) ?? null;
  const detail = (): Detail | null => {
    const d = props.store.taskDetail();
    return d && d.id === props.id ? { ...d, ...(summary() ?? {}) } : summary();
  };
  const status = () => {
    const d = detail();
    return d ? taskStatus(d, props.store.tasks()) : "queued";
  };
  const leases = () => (props.store.board()?.leases ?? []).filter((l) => l.task === props.id);
  const meta = () => {
    const d = detail();
    if (!d) return [];
    const out: { label: string; value: string }[] = [];
    if (d.role) out.push({ label: "role", value: d.role });
    if (d.deps?.length) {
      out.push({
        label: "deps",
        value: d.deps.map((id) => `${TASK_STATUS[taskStatus(props.store.tasks().find((t) => t.id === id) ?? { id, title: id }, props.store.tasks())].glyph}${id}`).join("  "),
      });
    }
    if (d.paths?.length) out.push({ label: "paths", value: d.paths.join("  ") });
    if (leases().length) out.push({ label: "leases", value: leases().map((l) => `${l.glob} (${l.holder ?? "?"})`).join("  ") });
    if (d.accept) out.push({ label: "gate", value: d.accept });
    if (d.note) out.push({ label: "note", value: d.note });
    return out;
  };
  const size = () => (props.touch ? "lg" : "sm");
  const can = () => props.store.canAct();
  const busy = (name: string) => props.store.pending().some((p) => p.endsWith(`:${props.id}`) && p.startsWith(name));

  async function loadDiff() {
    const id = props.id;
    try {
      loaded.set({ id, text: await props.store.diff(id, 64 * 1024) });
    } catch (e) {
      loaded.set({ id, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const footer = (
    <View class="flex-row flex-wrap justify-end gap-2">
      <If when={can() && status() === "approval"}>
        <Button testID="detail-reject" label="Reject…" variant="outline" size={size()} busy={busy("reviewReject")} onPress={() => props.onAction(A.rejectTask(props.store, props.id))} />
        <Button testID="detail-approve" label="Approve" variant="primary" size={size()} busy={busy("reviewApprove")} onPress={() => props.onAction(A.approveTask(props.store, props.id))} />
      </If>
      <If when={can() && (status() === "review" || status() === "blocked")}>
        <Button testID="detail-retry" label="Retry" variant="primary" size={size()} busy={busy("taskRetry")} onPress={() => props.onAction(A.retryTask(props.store, props.id))} />
      </If>
      <If when={can() && status() !== "done" && status() !== "cancelled" && status() !== "approval"}>
        <Button testID="detail-cancel" label="Cancel…" variant="outline" size={size()} busy={busy("taskCancel")} onPress={() => props.onAction(A.cancelTask(props.store, props.id))} />
      </If>
      <If when={detail()?.assignee}>
        <Button testID="detail-open-agent" label="Open Agent" variant="secondary" size={size()} onPress={() => props.onOpenAgent(detail()!.assignee!)} />
      </If>
    </View>
  );

  return (
    <Scroll testID="task-detail" class="flex-1">
      <If when={detail()} else={<Mono tone="muted">{`No task ${props.id}`}</Mono>}>
        <View class="flex-col gap-3">
          <TaskCard
            testID="task-detail-card"
            id={detail()!.id}
            title={detail()!.title}
            status={status()}
            assignee={detail()!.assignee ?? undefined}
            goal={detail()!.goal ?? undefined}
            meta={meta()}
            footer={footer}
          />
          <If when={detail()!.deps?.length}>
            <View class="flex-row flex-wrap items-center gap-1">
              <Mono size="xs" tone="muted">waits on</Mono>
              <Each of={detail()!.deps ?? []}>
                {(id) => <Button testID={`detail-dep-${id()}`} label={id()} variant="ghost" size="sm" onPress={() => props.onSelectTask(id())} />}
              </Each>
            </View>
          </If>
          <View class="flex-col gap-1">
            <View class="flex-row items-center gap-2">
              <Mono size="xs" tone="muted" class="flex-1">CHANGES</Mono>
              <Button testID="detail-diff" label={diff() === null ? "Show Changes" : "Reload"} variant="ghost" size="sm" onPress={() => void loadDiff()} />
            </View>
            <If when={diffError()}>
              <Mono size="xs" tone="error">{`✖ ${diffError()}`}</Mono>
            </If>
            <If when={diff() !== null}>
              <View class="rounded-sm bg-mantle p-2">
                <Text testID="detail-diff-text" class={`font-mono ${TEXT_SIZE.xs} text-foreground`}>{diff() || "(no changes)"}</Text>
              </View>
            </If>
          </View>
        </View>
      </If>
    </Scroll>
  );
}

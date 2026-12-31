// Task detail (README §5.3 inspector / §6.3 sheet): status, assignee, deps,
// goal, paths, leases, gate, note, the changeset on demand, and the footer
// actions by status. Gate output is not in the API (G7): not shown.
import { effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { Store, TaskDetail as Detail } from "../../store";
import { ActionButton, InsetCard, Label, errorText } from "../../ui";
import type { ConfirmSpec } from "../../ui";
import * as A from "./actions";
import { taskStatus } from "./model";
import { Code, TaskMark } from "./v3";

export interface TaskDetailProps {
  store: Store;
  id: string;
  /** Opens an action dialog. */
  onAction: (spec: ConfirmSpec) => void;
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
  /** Label / value rows; `code` values (paths, gate, leases) are mono. */
  const meta = () => {
    const d = detail();
    if (!d) return [];
    const out: { label: string; value: string; code?: boolean }[] = [];
    if (d.assignee) out.push({ label: "Assignee", value: d.assignee });
    if (d.role) out.push({ label: "Role", value: d.role });
    if (d.paths?.length) out.push({ label: "Paths", value: d.paths.join("\n"), code: true });
    if (leases().length) out.push({ label: "Leases", value: leases().map((l) => `${l.glob} (${l.holder ?? "?"})`).join("\n"), code: true });
    if (d.accept) out.push({ label: "Gate", value: d.accept, code: true });
    if (d.note) out.push({ label: "Note", value: d.note });
    return out;
  };
  const size = () => (props.touch ? "lg" : "sm") as "lg" | "sm";
  const can = () => props.store.canAct();
  const busy = (name: string) => props.store.pending().some((p) => p.endsWith(`:${props.id}`) && p.startsWith(name));

  async function loadDiff() {
    const id = props.id;
    try {
      loaded.set({ id, text: await props.store.diff(id, 64 * 1024) });
    } catch (e) {
      loaded.set({ id, error: errorText(e) });
    }
  }

  const footer = (
    <View class="flex-row flex-wrap gap-2">
      <If when={can() && status() === "approval"}>
        <ActionButton testID="detail-reject" label="Reject…" kind="neutral" size={size()} busy={busy("reviewReject")} onPress={() => props.onAction(A.rejectTask(props.store, props.id))} />
        <ActionButton testID="detail-approve" label="Approve" kind="primary" size={size()} busy={busy("reviewApprove")} onPress={() => props.onAction(A.approveTask(props.store, props.id))} />
      </If>
      <If when={can() && (status() === "review" || status() === "blocked")}>
        <ActionButton testID="detail-retry" label="Retry" kind="primary" size={size()} busy={busy("taskRetry")} onPress={() => props.onAction(A.retryTask(props.store, props.id))} />
      </If>
      <If when={can() && status() !== "done" && status() !== "cancelled" && status() !== "approval"}>
        <ActionButton testID="detail-cancel" label="Cancel…" kind="neutral" size={size()} busy={busy("taskCancel")} onPress={() => props.onAction(A.cancelTask(props.store, props.id))} />
      </If>
      <If when={detail()?.assignee}>
        <ActionButton testID="detail-open-agent" label="Open agent" kind="neutral" size={size()} onPress={() => props.onOpenAgent(detail()!.assignee!)} />
      </If>
    </View>
  );

  return (
    <Scroll testID="task-detail" class="flex-1">
      <If when={detail()} else={<Label tone="muted">{`No task ${props.id}`}</Label>}>
        <View class="flex-col gap-3">
          <View testID="task-detail-card" class="flex-col gap-2">
            <View class="flex-row items-center gap-2">
              <Code tone="faint">{detail()!.id}</Code>
              <View class="flex-1" />
              <TaskMark testID="task-detail-status" status={status()} />
            </View>
            <Label size="lg" tone="strong">{detail()!.title}</Label>
            <If when={detail()!.goal}>
              <Label tone="text">{detail()!.goal!}</Label>
            </If>
          </View>
          <If when={meta().length > 0}>
            <InsetCard padded class="gap-2">
              <Each of={meta()}>
                {(m) => (
                  <View class="flex-row gap-3">
                    <Label size="sm" tone="faint" class="w-16">{m().label}</Label>
                    <If when={m().code} else={<Label size="sm" class="flex-1">{m().value}</Label>}>
                      <Code class="flex-1">{m().value}</Code>
                    </If>
                  </View>
                )}
              </Each>
            </InsetCard>
          </If>
          <If when={detail()!.deps?.length}>
            <View class="flex-row flex-wrap items-center gap-1">
              <Label size="sm" tone="faint">Waits on</Label>
              <Each of={detail()!.deps ?? []}>
                {(id) => <ActionButton testID={`detail-dep-${id()}`} label={id()} kind="ghost" size="sm" onPress={() => props.onSelectTask(id())} />}
              </Each>
            </View>
          </If>
          {footer}
          <View class="flex-col gap-1">
            <View class="flex-row items-center gap-2">
              <Label size="xs" tone="faint" class="flex-1">CHANGES</Label>
              <ActionButton testID="detail-diff" label={diff() === null ? "Show changes" : "Reload"} kind="ghost" size="sm" onPress={() => void loadDiff()} />
            </View>
            <If when={diffError()}>
              <Label size="sm" tone="red">{diffError()!}</Label>
            </If>
            <If when={diff() !== null}>
              <View class="rounded-[6px] bg-background p-2">
                <Text testID="detail-diff-text" class="font-mono text-[12px] leading-[16px] text-foreground">{diff() || "(no changes)"}</Text>
              </View>
            </If>
          </View>
        </View>
      </If>
    </Scroll>
  );
}

// The workspace's right rail, 320 wide (v4-SPEC §3.1): TASK (title, goal,
// deps, lane, the acceptance gate), CHECKS (Leases → Gate → Review → Commit;
// a failed gate offers "Send failure to agent" and "Log"), CHANGED FILES (from
// the task's diff), LEASE REQUESTS and LEASES. Sections without data are not
// drawn. Lease requests have no operator call (API gap 35): Release asks the
// holding agent to release it; Keep dismisses the request here.
import { effect, signal, Text, untracked, View } from "nsh";
import { Scroll } from "nsh";
import type { LeaseRequest, Store, TaskDetail, TaskSummary } from "../../store";
import { ActionButton, errorText, Label } from "../../ui";
import { LeaseRequestCard } from "./ApprovalCard";
import { type ChangedFile, changedFiles } from "./model";

export interface RailProps {
  store: Store;
  agent: string;
  task: TaskSummary | null;
  /** Opens the task drawer (at a tab / file), when the shell has one. */
  openTask: (id: string, opts?: { tab?: string; file?: string }) => void;
}

type Check = "ok" | "failed" | "pending" | "none";
const CHECK_MARK: Record<Check, { glyph: string; tone: string }> = {
  ok: { glyph: "✓", tone: "text-tone-green" },
  failed: { glyph: "✖", tone: "text-tone-red" },
  pending: { glyph: "◌", tone: "text-tone-amber" },
  none: { glyph: "◌", tone: "text-faint" },
};

/** The check strip of a task status. */
export function checksOf(status: string | null | undefined, hasLeases: boolean): Record<"Leases" | "Gate" | "Review" | "Commit", Check> {
  const s = status ?? "";
  const gate: Check = s === "review" ? "failed" : s === "approval" || s === "done" ? "ok" : "none";
  const review: Check = s === "approval" ? "pending" : s === "done" ? "ok" : "none";
  return { Leases: hasLeases || s === "done" ? "ok" : "none", Gate: gate, Review: review, Commit: s === "done" ? "ok" : "none" };
}

const Section = (props: { title: string; right?: string; testID?: string; children: any }) => (
  <View testID={props.testID} class="gap-2.5 border-b border-hairline px-4 py-4">
    <View class="flex-row items-center">
      <Text class="flex-1 text-[11px] leading-[14px] font-semibold text-muted-foreground">{props.title}</Text>
      <If when={props.right}>
        <Label size="sm" tone="faint">{props.right ?? ""}</Label>
      </If>
    </View>
    {props.children}
  </View>
);

export function Rail(props: RailProps) {
  const s = props.store;
  const files = signal<ChangedFile[]>([]);
  const gateTail = signal<string | null>(null);
  const sendState = signal<string | null>(null);

  const detail = (): TaskDetail | null => {
    const d = s.taskDetail();
    return d && d.id === props.task?.id ? d : null;
  };
  // The task's goal and gate (task_get), its diff, and the gate log when it failed.
  // Keyed on the task id and status only: the task object changes every snapshot.
  effect(() => {
    const id = props.task?.id ?? null;
    const status = props.task?.status ?? null;
    untracked(() => {
      files.set([]);
      gateTail.set(null);
      if (!id) return;
      if (s.taskDetail()?.id !== id) s.openTask(id).catch(() => undefined);
      s.diff(id)
        .then((d) => props.task?.id === id && files.set(changedFiles(d)))
        .catch(() => undefined);
      if (status === "review")
        s.gateLog(id, 4000)
          .then((g) => props.task?.id === id && gateTail.set(g.text))
          .catch(() => undefined);
    });
  });

  const leases = () => (s.board()?.leases ?? []).filter((l) => (props.task && l.task === props.task.id) || (!l.task && l.holder === props.agent));
  const requests = () => s.leaseRequests().filter((r) => (props.task && r.task === props.task.id) || leases().some((l) => l.glob === r.glob));
  const checks = () => checksOf(props.task?.status, leases().length > 0);
  const failLine = () => (gateTail() ?? "").split("\n").filter((l) => /fail|error/i.test(l)).slice(-1)[0] ?? "Gate failed";

  const sendFailure = async () => {
    sendState.set(null);
    try {
      const tail = (gateTail() ?? "").split("\n").slice(-30).join("\n");
      const r = await s.prompt(props.agent, `The gate of ${props.task?.id} failed. Fix it and finish the task again.\n\n${tail}`.trim());
      sendState.set(r === "queued" ? "Queued" : "Sent");
    } catch (e) {
      sendState.set(errorText(e));
    }
  };
  const release = async (r: LeaseRequest, commit: boolean) => {
    try {
      await s.prompt(props.agent, `${r.from} asks for your lease on ${r.glob}${r.reason ? ` (${r.reason})` : ""}. Release it with lease_release${commit ? " and commit: true" : ""}.`);
      s.setLeaseRequests(s.leaseRequests().filter((x) => x.id !== r.id));
    } catch (e) {
      sendState.set(errorText(e));
    }
  };

  return (
    <Scroll testID="agent-rail" class="w-[320px] border-l border-hairline bg-background" contentClass="pb-6">
      <If
        when={props.task}
        else={
          <Section title="TASK">
            <Label size="sm" tone="muted">{`${props.agent} has no task.`}</Label>
          </Section>
        }>
        <Section testID="rail-task" title="TASK" right={props.task?.id}>
          <Label testID="rail-task-title" size="lg" tone="strong">{props.task?.title ?? ""}</Label>
          <If when={detail()?.goal}>
            <Label size="sm" tone="text">{detail()?.goal ?? ""}</Label>
          </If>
          <View class="flex-row gap-6">
            <If when={(props.task?.deps ?? []).length > 0}>
              <View class="gap-0.5">
                <Label size="sm" tone="faint">Deps</Label>
                <Label size="sm" tone="text">{(props.task?.deps ?? []).join(", ")}</Label>
              </View>
            </If>
            <If when={typeof props.task?.lane === "string"}>
              <View class="gap-0.5">
                <Label size="sm" tone="faint">Lane</Label>
                <Label size="sm" tone="text">{String(props.task?.lane ?? "")}</Label>
              </View>
            </If>
            <View class="gap-0.5">
              <Label size="sm" tone="faint">Status</Label>
              <Label size="sm" tone="text">{props.task?.status ?? ""}</Label>
            </View>
          </View>
          <If when={detail()?.accept}>
            <View testID="rail-gate" class="gap-1 rounded-md bg-surface px-3 py-2">
              <Label size="sm" tone="faint">Acceptance gate</Label>
              <Text class="font-mono text-[12.5px] leading-[17px] text-strong">{detail()?.accept ?? ""}</Text>
            </View>
          </If>
        </Section>

        <Section testID="rail-checks" title="CHECKS">
          <View class="flex-row flex-wrap items-center gap-1.5">
            <Each of={Object.entries(checks())}>
              {(c, i) => (
                <View class="flex-row items-center gap-1">
                  <If when={i() > 0}>
                    <Text class="text-[11px] leading-[14px] text-faint">›</Text>
                  </If>
                  <Text class={`text-[12px] leading-[16px] ${CHECK_MARK[c()[1]].tone}`}>{CHECK_MARK[c()[1]].glyph}</Text>
                  <Label testID={`rail-check-${c()[0].toLowerCase()}`} size="sm" tone={c()[1] === "none" ? "faint" : "text"}>{c()[0]}</Label>
                </View>
              )}
            </Each>
          </View>
          <If when={checks().Gate === "failed"}>
            <View testID="rail-gate-failed" class="gap-1.5 rounded-md bg-tone-red-bg px-3 py-2">
              <Label size="sm" tone="red" truncate>{failLine()}</Label>
              <View class="flex-row items-center gap-1">
                <If when={s.canAct()}>
                  <ActionButton testID="rail-send-failure" label="Send failure to agent" kind="ghost" size="sm" onPress={() => void sendFailure()} />
                </If>
                <ActionButton testID="rail-gate-log" label="Log" kind="ghost" size="sm" onPress={() => props.task && props.openTask(props.task.id, { tab: "gate" })} />
                <If when={sendState()}>
                  <Label testID="rail-send-state" size="sm" tone="muted">{sendState() ?? ""}</Label>
                </If>
              </View>
            </View>
          </If>
        </Section>

        <If when={files().length > 0}>
          <Section testID="rail-files" title="CHANGED FILES" right={`${files().length} · +${files().reduce((a, f) => a + f.added, 0)} −${files().reduce((a, f) => a + f.removed, 0)}`}>
            <Each of={files()}>
              {(f) => (
                <View testID="rail-file" class="flex-row items-center gap-2" onPress={() => props.task && props.openTask(props.task.id, { tab: "changes", file: f().path })}>
                  <Text class={`w-4 rounded-[3px] text-center font-mono text-[10px] leading-[14px] ${f().status === "A" ? "bg-tone-green/20 text-tone-green" : f().status === "D" ? "bg-tone-red-bg text-tone-red" : "bg-primary/20 text-tone-blue"}`}>{f().status}</Text>
                  <Text class="flex-1 font-mono text-[12.5px] leading-[17px] text-foreground line-clamp-1">{f().path}</Text>
                  <Text class="font-mono text-[12px] leading-[16px] text-tone-green">{f().added ? `+${f().added}` : ""}</Text>
                  <Text class="font-mono text-[12px] leading-[16px] text-tone-red">{f().removed ? `−${f().removed}` : ""}</Text>
                </View>
              )}
            </Each>
          </Section>
        </If>
      </If>

      <If when={requests().length > 0}>
        <Section testID="rail-lease-requests" title="LEASE REQUESTS" right={String(requests().length)}>
          <Each of={requests()}>
            {(r) => (
              <LeaseRequestCard
                req={r()}
                canAct={s.canAct()}
                onRelease={(commit) => void release(r(), commit)}
                onKeep={() => s.setLeaseRequests(s.leaseRequests().filter((x) => x.id !== r().id))}
              />
            )}
          </Each>
        </Section>
      </If>

      <If when={leases().length > 0}>
        <Section testID="rail-leases" title="LEASES">
          <Each of={leases()}>{(l) => <Text class="font-mono text-[12.5px] leading-[18px] text-foreground">{l().glob}</Text>}</Each>
        </Section>
      </If>
    </Scroll>
  );
}

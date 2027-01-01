// The workspace's right rail, 320 wide (v4-SPEC §3.1, v5-GAPS §1.6): TASK
// (title, goal, deps with ✓ once done, lane, since the claim, the acceptance
// gate), CHECKS (the ui CheckStrip: Leases › Gate › Review › Commit with
// "last run"; a failed gate summarises the fail count and offers "Send failure
// to agent" and "Log"), CHANGED FILES (from the task's diff), LEASE REQUESTS
// and LEASES. A task-less agent shows AGENT (role, harness, model, pane, cwd)
// and RECENT TASKS (the last 3 it finished) instead. Sections without data are
// not drawn. Lease requests: a 0.52 host lists them (lease_requests) and
// Release / Keep answer for the holder (lease_release {task, glob, commit},
// lease_keep {request_id, reason}); older hosts have no call (API gap 35):
// Release asks the holding agent to release it, Keep dismisses it here.
import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { LeaseRequest, Store, TaskDetail, TaskSummary } from "../../store";
import { ActionButton, type CheckState, CheckStrip, checkSteps, errorText, Icon, Label } from "../../ui";
import { tildePath } from "../panes/model";
import { LeaseRequestCard } from "./ApprovalCard";
import { type ChangedFile, changedFiles, friendlyModel } from "./model";

export interface RailProps {
  store: Store;
  agent: string;
  task: TaskSummary | null;
  /** Opens the task drawer (at a tab / file), when the shell has one. */
  openTask: (id: string, opts?: { tab?: string; file?: string }) => void;
}

type Check = "ok" | "failed" | "pending" | "none";

/** The check strip of a task status ("pending": a review in progress, drawn as the blue spinner). */
export function checksOf(status: string | null | undefined, hasLeases: boolean): Record<"Leases" | "Gate" | "Review" | "Commit", Check> {
  const s = status ?? "";
  const gate: Check = s === "review" ? "failed" : s === "approval" || s === "done" ? "ok" : "none";
  const review: Check = s === "approval" ? "pending" : s === "done" ? "ok" : "none";
  return { Leases: hasLeases || s === "done" ? "ok" : "none", Gate: gate, Review: review, Commit: s === "done" ? "ok" : "none" };
}

/** The rail's checks as CheckStrip states: a pending review runs (blue spinner); nothing yet is pending. */
export const STRIP_STATE: Record<Check, CheckState> = { ok: "ok", failed: "failed", pending: "running", none: "pending" };

/** 24 h clock time of `ms` ("10:42"); a date ("Dec 31 10:42") when it is not today. */
export function railClock(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  const t = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (new Date(now).toDateString() === d.toDateString()) return t;
  return `${d.toLocaleString("en-US", { month: "short" })} ${d.getDate()} ${t}`;
}

/** The failed-gate line: "Gate failed: 6 tests failed" when the log counts failures, else its last fail line. */
export function gateFailSummary(log: string | null | undefined): string {
  const lines = (log ?? "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /(\d+)\s+(?:tests?\s+)?fail(?:ed|ing|ures?)\b/i.exec(lines[i]);
    if (m && Number(m[1]) > 0) return `Gate failed: ${m[1]} ${m[1] === "1" ? "test" : "tests"} failed`;
  }
  return lines.filter((l) => /fail|error/i.test(l)).slice(-1)[0]?.trim() || "Gate failed";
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

/** A label over a value: the TASK trio (Deps · Lane · Since) and the AGENT rows. */
const Field = (props: { label: string; testID?: string; children: any }) => (
  <View class="gap-0.5">
    <Label size="sm" tone="faint">{props.label}</Label>
    <View testID={props.testID} class="flex-row flex-wrap items-center gap-1">{props.children}</View>
  </View>
);

export function Rail(props: RailProps) {
  const s = props.store;
  const files = signal<ChangedFile[]>([]);
  const gateTail = signal<string | null>(null);
  const sendState = signal<string | null>(null);
  /** A refused lease_release / lease_keep (e.g. touched files without commit). */
  const leaseError = signal<string | null>(null);
  const now = signal(Date.now());
  const clock = setInterval(() => now.set(Date.now()), 15000);
  cleanup(() => clearInterval(clock));

  const detail = (): TaskDetail | null => {
    const d = s.taskDetail();
    return d && d.id === props.task?.id ? d : null;
  };
  // The task's goal and gate (task_get), its diff, and the gate log when it failed.
  // Keyed on the task id and status only: the task object changes every snapshot, and
  // `props.task` is read through the agent's view, which changes whenever its output
  // stamp moves (1/s while it works). The computed string stops those (perf C3: a
  // diff per second with a busy agent's Conversation open).
  const key = computed(() => (props.task ? `${props.task.status ?? ""}\u0000${props.task.id}` : null));
  effect(() => {
    const k = key();
    const id = k === null ? null : k.slice(k.indexOf("\u0000") + 1);
    const status = k === null ? null : k.slice(0, k.indexOf("\u0000")) || null;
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
  const steps = () => {
    const c = checks();
    return checkSteps({ leases: STRIP_STATE[c.Leases], gate: STRIP_STATE[c.Gate], review: STRIP_STATE[c.Review], commit: STRIP_STATE[c.Commit] });
  };
  const meta = () => (props.task ? s.taskMeta(props.task.id) : null);
  /** The gate event time: when the gate last passed (the ledger's done / approval event). */
  const lastRun = () => {
    const g = detail()?.gate;
    const at = g?.at != null ? g.at * 1000 : meta()?.doneAt;
    return at ? railClock(at, now()) : undefined;
  };
  const since = () => {
    const at = meta()?.claimedAt;
    return at ? railClock(at, now()) : null;
  };
  const depDone = (id: string) => s.tasks().some((t) => t.id === id && t.status === "done");

  // A task-less agent: who it is and what it finished last.
  const view = () => s.agentView(props.agent);
  const summary = () => s.agents().find((a) => a.name === props.agent || a.id === props.agent) as
    | (Record<string, unknown> & { id: string; role?: string | null; kind?: string | null })
    | undefined;
  const pane = () => {
    const id = view()?.pane ?? (summary()?.pane as string | null | undefined) ?? null;
    return id ? (s.panes().find((p) => p.id === id) ?? null) : null;
  };
  const agentRows = (): [string, string, boolean][] => {
    const a = summary();
    const rows: [string, string, boolean][] = [];
    const role = view()?.role ?? a?.role;
    if (role) rows.push(["Role", String(role), false]);
    const harness = view()?.harness || (a?.harness as string | undefined) || a?.kind;
    if (harness) rows.push(["Harness", String(harness), false]);
    if (typeof a?.model === "string" && a.model) rows.push(["Model", friendlyModel(a.model), false]);
    const paneId = view()?.pane ?? pane()?.id;
    if (paneId) rows.push(["Pane", paneId, true]);
    const cwd = pane()?.cwd;
    if (cwd) rows.push(["Cwd", tildePath(cwd), true]);
    return rows;
  };
  const recent = () => {
    const mine = new Set([props.agent, summary()?.id].filter(Boolean) as string[]);
    return s
      .tasks()
      .filter((t) => t.status === "done" && !!t.assignee && mine.has(t.assignee))
      .map((t) => ({ t, m: s.taskMeta(t.id) }))
      // 0.52 has no finish time per task in team_status: the newest claim orders them then.
      .sort((a, b) => (b.m.doneAt ?? b.m.claimedAt ?? 0) - (a.m.doneAt ?? a.m.claimedAt ?? 0))
      .slice(0, 3);
  };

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
    leaseError.set(null);
    if (r.hostId != null) {
      try {
        await s.leaseRelease(r, commit);
      } catch (e) {
        leaseError.set(errorText(e));
      }
      return;
    }
    try {
      await s.prompt(props.agent, `${r.from} asks for your lease on ${r.glob}${r.reason ? ` (${r.reason})` : ""}. Release it with lease_release${commit ? " and commit: true" : ""}.`);
      s.setLeaseRequests(s.leaseRequests().filter((x) => x.id !== r.id));
    } catch (e) {
      sendState.set(errorText(e));
    }
  };
  const keep = async (r: LeaseRequest) => {
    leaseError.set(null);
    if (r.hostId == null) {
      s.setLeaseRequests(s.leaseRequests().filter((x) => x.id !== r.id));
      return;
    }
    try {
      await s.leaseKeep(r, `${props.agent} keeps ${r.glob} for now (answered from the app).`);
    } catch (e) {
      leaseError.set(errorText(e));
    }
  };
  const harnessOf = (name: string) => {
    const v = s.agentView(name);
    if (v?.harness) return v.harness;
    const a = s.agents().find((x) => x.name === name || x.id === name);
    return (a?.kind as string | null | undefined) ?? null;
  };

  return (
    <Scroll testID="agent-rail" class="w-[320px] border-l border-hairline bg-background" contentClass="pb-6">
      <If
        when={props.task}
        else={
          <View>
            <Section testID="rail-agent" title="AGENT">
              <Label testID="rail-no-task" size="sm" tone="muted">{`${props.agent} has no task.`}</Label>
              <Each of={agentRows()}>
                {(r) => (
                  <View testID={`rail-agent-${r()[0].toLowerCase()}`} class="flex-row items-center gap-3">
                    <Label class="w-[64px]" size="sm" tone="faint">{r()[0]}</Label>
                    <If when={r()[2]} else={<Label class="flex-1" size="sm" tone="text" truncate>{r()[1]}</Label>}>
                      <Text class="flex-1 font-mono text-[12.5px] leading-[17px] text-foreground line-clamp-1">{r()[1]}</Text>
                    </If>
                  </View>
                )}
              </Each>
            </Section>
            <If when={recent().length > 0}>
              <Section testID="rail-recent" title="RECENT TASKS">
                <Each of={recent()}>
                  {(r) => (
                    <View testID="rail-recent-task" class="flex-row items-center gap-2" onPress={() => props.openTask(r().t.id)}>
                      <Icon name="circle-check" size={14} tone="green" />
                      <View class="flex-1 gap-0.5">
                        <Label size="sm" tone="text" truncate>{r().t.title}</Label>
                        <Text class="font-mono text-[11px] leading-[14px] text-faint line-clamp-1">{[r().t.id, r().m.commit].filter(Boolean).join(" · ")}</Text>
                      </View>
                      <If when={r().m.doneAt}>
                        <Label size="sm" tone="faint">{railClock(r().m.doneAt ?? 0, now())}</Label>
                      </If>
                    </View>
                  )}
                </Each>
              </Section>
            </If>
          </View>
        }>
        <Section testID="rail-task" title="TASK" right={props.task?.id}>
          <Label testID="rail-task-title" size="lg" tone="strong">{props.task?.title ?? ""}</Label>
          <If when={detail()?.goal}>
            <Label size="sm" tone="text">{detail()?.goal ?? ""}</Label>
          </If>
          <View class="flex-row gap-6">
            <If when={(props.task?.deps ?? []).length > 0}>
              <Field label="Deps" testID="rail-deps">
                <Each of={props.task?.deps ?? []}>
                  {(d, i) => (
                    <View testID={`rail-dep-${d()}`} class="flex-row items-center gap-0.5">
                      <Label size="sm" tone="text">{d()}</Label>
                      <If when={depDone(d())}>
                        <Icon testID={`rail-dep-${d()}-done`} name="check" size={12} tone="green" label="done" />
                      </If>
                      <If when={i() < (props.task?.deps ?? []).length - 1}>
                        <Label size="sm" tone="text">,</Label>
                      </If>
                    </View>
                  )}
                </Each>
              </Field>
            </If>
            <If when={typeof props.task?.lane === "string"}>
              <Field label="Lane">
                <Label size="sm" tone="text">{String(props.task?.lane ?? "")}</Label>
              </Field>
            </If>
            <If when={since()}>
              <Field label="Since" testID="rail-since">
                <Label size="sm" tone="text">{since() ?? ""}</Label>
              </Field>
            </If>
          </View>
          <If when={detail()?.accept}>
            <View testID="rail-gate" class="gap-1 rounded-md bg-surface px-3 py-2">
              <Label size="sm" tone="faint">Acceptance gate</Label>
              <Text class="font-mono text-[12.5px] leading-[17px] text-strong">{detail()?.accept ?? ""}</Text>
            </View>
          </If>
        </Section>

        <Section testID="rail-checks" title="CHECKS">
          <CheckStrip testID="rail-check" steps={steps()} lastRun={lastRun()} />
          <If when={checks().Gate === "failed"}>
            <View testID="rail-gate-failed" class="gap-1.5 rounded-md bg-tone-red-bg px-3 py-2">
              <Label testID="rail-gate-summary" size="sm" tone="red" truncate>{gateFailSummary(gateTail() ?? (detail()?.gate?.passed === false ? (detail()?.gate?.summary ?? null) : null))}</Label>
              <View class="flex-row items-center gap-1">
                <If when={s.canAct()}>
                  <ActionButton testID="rail-send-failure" label="Send failure to agent" icon="send" kind="ghost" size="sm" onPress={() => void sendFailure()} />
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
                harness={harnessOf(r().from)}
                now={now()}
                onRelease={(commit) => void release(r(), commit)}
                onKeep={() => void keep(r())}
              />
            )}
          </Each>
          <If when={leaseError()}>
            <Label testID="rail-lease-error" size="sm" tone="red">{leaseError() ?? ""}</Label>
          </If>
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

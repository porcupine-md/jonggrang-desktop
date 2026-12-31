// Machine and project pages (§5.6). Team start/stop and Edit Team have no API
// in the store yet, so those actions are hidden (design principle 7).
import { effect, Scroll, signal, View } from "nsh";
import type { Store } from "../../store";
import { Badge, Button, ConfirmDialog, type ConfirmSpec, CONNECTION_STATUS, ContextMeter, Mono, StatusGlyph, TaskGlyph, TONE_TEXT } from "../../ui";
import type { ScreenProps } from "../types";
import { agentStatusOf, connLine, grantLine, hostRows, machineConn, modePill, oldHostHint, pairingLine } from "./model";
import { canManageSessions, createSessionSpec, killSessionSpec, renameSessionSpec } from "./sessions";

export function MachinePage(props: ScreenProps) {
  const project = () => (props.item.kind === "project" ? props.item : null);
  const machine = () => (props.item.kind === "machine" ? props.item.name : (props.store.conn().machine ?? ""));
  return (
    <View testID="screen-machine-page" class="flex-1">
      <If when={project()} else={<MachineDetail {...props} machine={machine()} />}>
        {(p) => <ProjectPage {...props} project={p().name} machine={p().machine ?? props.store.conn().machine} />}
      </If>
    </View>
  );
}

function Section(props: { title: string; trailing?: import("nsh").JSX.Element; children?: import("nsh").JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-1">
      <View class="h-6 flex-row items-center justify-between">
        <Mono size="xs" tone="subtext" bold>{props.title}</Mono>
        {props.trailing}
      </View>
      {props.children}
    </View>
  );
}

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

function MachineDetail(props: ScreenProps & { machine: string }) {
  const store = props.store;
  const touch = () => props.shell.layout() === "mobile";
  const size = () => (touch() ? "lg" : "sm");
  const saved = () => store.machines().find((m) => m.name === props.machine) ?? null;
  const here = () => store.conn().machine === props.machine;
  const online = () => here() && store.online();
  const state = () => CONNECTION_STATUS[machineConn(store.conn(), props.machine)];
  const pill = () => modePill(here() ? (store.mode() ?? saved()?.mode) : saved()?.mode);
  const confirm = signal(false);
  const error = signal<string | null>(null);
  const dialog = signal<ConfirmSpec | null>(null);
  const host = () => (online() ? store.hostInfo() : null);
  const hint = () => (online() ? oldHostHint(store.grant(), store.supports, store.hostInfo()?.version) : null);
  const manage = () => canManageSessions(store);

  effect(() => {
    if (online()) store.loadSessions().catch(() => {});
  });

  const openProject = (name: string) => {
    void store.setProject(name).catch(() => {});
    props.shell.open({ kind: "project", name, machine: props.machine });
  };
  const forget = async () => {
    try {
      await store.forget(props.machine);
      props.shell.open({ kind: "view", view: "machines" });
    } catch (e) {
      error.set(err(e));
    } finally {
      confirm.set(false);
      void store.refreshMachines();
    }
  };

  return (
    <View testID="machine-detail" class="flex-1 bg-background">
      <View class="min-h-11 flex-row flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Mono class={TONE_TEXT[state().tone]} size="base">{state().glyph}</Mono>
        <Mono bold size="base">{props.machine}</Mono>
        <If when={pill()}>
          <Badge label={pill()!.label} tone={pill()!.tone} />
        </If>
        <Mono testID="machine-page-state" size="xs" tone="muted" class="flex-1" truncate>{connLine(store.conn(), props.machine)}</Mono>
        <If
          when={online()}
          else={<Button testID="machine-page-connect" label={here() ? "Reconnect" : "Connect"} variant="primary" size={size()} onPress={() => (here() ? store.reconnect() : store.connect(props.machine).catch((e) => error.set(err(e))))} />}
        >
          <Button testID="machine-page-disconnect" label="Disconnect" variant="outline" size={size()} onPress={() => store.disconnect()} />
        </If>
      </View>
      <Scroll class="flex-1">
        <View class="gap-4 p-4">
          <If when={!saved()}>
            <Mono tone="muted">{`${props.machine} is not paired.`}</Mono>
          </If>
          <If when={online()}>
            <If when={hint()}>
              <Mono testID="machine-page-old-host" size="xs" tone="warn">{`⚠ ${hint()}`}</Mono>
            </If>
            <If when={host() || store.grant()}>
              <Section title="HOST" testID="machine-page-host">
                <Each of={host() ? hostRows(host()!) : []} key={(r) => r.label}>
                  {(r) => (
                    <View testID={`machine-host-${r().label}`} class="min-h-6 flex-row items-center gap-2">
                      <Mono size="xs" tone="muted" class="w-24">{r().label}</Mono>
                      <Mono size="xs" class="flex-1" truncate>{r().value}</Mono>
                    </View>
                  )}
                </Each>
                <If when={store.grant()}>
                  {(g) => (
                    <View testID="machine-host-grant" class="min-h-6 flex-row items-center gap-2">
                      <Mono size="xs" tone="muted" class="w-24">granted</Mono>
                      <Mono size="xs" class="flex-1" truncate>{grantLine(g())}</Mono>
                    </View>
                  )}
                </If>
              </Section>
            </If>
            <Section title="PROJECTS" testID="machine-page-projects">
              <If when={store.projects().length === 0}>
                <Mono size="xs" tone="muted">No projects on this machine yet.</Mono>
              </If>
              <Each of={store.projects()} key={(p) => p.name}>
                {(p) => (
                  <View testID={`page-project-${p().name}`} class="min-h-7 flex-row flex-wrap items-center gap-2">
                    <Mono tone={p().running ? "ok" : "muted"}>{p().running ? "●" : "○"}</Mono>
                    <Mono bold={p().running}>{p().name}</Mono>
                    <Mono size="xs" tone="muted" class="flex-1" truncate>{p().path}</Mono>
                    <Mono size="xs" tone={p().running ? "ok" : "muted"}>{p().running ? "team running" : "stopped"}</Mono>
                    <Button testID={`page-project-${p().name}-open`} label="Open" variant="outline" size={size()} onPress={() => openProject(p().name)} />
                  </View>
                )}
              </Each>
            </Section>
            <If when={store.sessions()}>
              {(s) => (
                <Section
                  title="SESSIONS"
                  testID="machine-page-sessions"
                  trailing={
                    <If when={manage()}>
                      <Button testID="session-new" label="＋ New session" variant="ghost" size={size()} onPress={() => dialog.set(createSessionSpec(store))} />
                    </If>
                  }
                >
                  <Each of={s().sessions} key={(x) => x.name}>
                    {(x) => (
                      <View testID={`session-${x().name}`} class={`flex-row items-center gap-2 ${touch() ? "min-h-11" : "min-h-7"}`}>
                        <Mono tone={x().running ? "ok" : "muted"}>{x().running ? "●" : "○"}</Mono>
                        <Mono>{x().name}</Mono>
                        <If when={x().name === store.session()}>
                          <Mono size="xs" tone="accent">◂ here</Mono>
                        </If>
                        <If when={x().default}>
                          <Mono size="xs" tone="muted">default</Mono>
                        </If>
                        <Mono size="xs" tone="muted" class="flex-1">{x().running ? "running" : "stopped"}</Mono>
                        <If when={manage()}>
                          <Button
                            testID={`session-${x().name}-rename`}
                            label="Rename…"
                            variant="ghost"
                            size={size()}
                            busy={store.pending().includes(`sessionRename:${x().name}`)}
                            onPress={() => dialog.set(renameSessionSpec(store, x().name))}
                          />
                          <If when={x().running}>
                            <Button
                              testID={`session-${x().name}-kill`}
                              label="Kill…"
                              variant="ghost"
                              size={size()}
                              busy={store.pending().includes(`sessionKill:${x().name}`)}
                              onPress={() => dialog.set(killSessionSpec(store, x().name))}
                            />
                          </If>
                        </If>
                      </View>
                    )}
                  </Each>
                </Section>
              )}
            </If>
          </If>
          <If when={saved()}>
            {(m) => (
              <Section title="PAIRING" testID="machine-page-pairing">
                <View class="flex-row flex-wrap items-center gap-2">
                  <Mono size="xs" tone="muted" class="flex-1">{pairingLine(m())}</Mono>
                  <If
                    when={confirm()}
                    else={<Button testID="machine-page-forget" label="Forget…" variant="ghost" size={size()} onPress={() => confirm.set(true)} />}
                  >
                    <Mono size="xs" tone="warn">{`Forget ${props.machine}?`}</Mono>
                    <Button testID="machine-page-forget-yes" label="Forget" variant="destructive" size={size()} onPress={() => void forget()} />
                    <Button label="Cancel" variant="ghost" size={size()} onPress={() => confirm.set(false)} />
                  </If>
                </View>
              </Section>
            )}
          </If>
          <If when={error()}>
            <Mono size="xs" tone="error">{`✖ ${error()}`}</Mono>
          </If>
        </View>
      </Scroll>
      <ConfirmDialog testID="session-dialog" spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

function ProjectPage(props: ScreenProps & { project: string; machine: string | null }) {
  const store = props.store;
  const touch = () => props.shell.layout() === "mobile";
  const size = () => (touch() ? "lg" : "sm");
  const info = () => store.projects().find((p) => p.name === props.project) ?? null;
  const tasks = () => store.tasks();
  const done = () => tasks().filter((t) => t.status === "done").length;
  const approvals = () => tasks().filter((t) => t.status === "approval");
  const error = signal<string | null>(null);
  const view = (v: "board" | "files" | "memory") => props.shell.open({ kind: "view", view: v, project: props.project });

  return (
    <View testID="project-page" class="flex-1 bg-background">
      <View class="min-h-11 flex-row flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Mono bold size="base">{props.project}</Mono>
        <If when={props.machine}>
          <Mono size="xs" tone="muted">{`on ${props.machine}`}</Mono>
        </If>
        <Mono size="xs" tone="muted" class="flex-1" truncate>{info()?.path ?? ""}</Mono>
        <If when={tasks().length > 0}>
          <Mono testID="project-progress" size="xs" tone="subtext">{`${done()}/${tasks().length} tasks`}</Mono>
        </If>
        <Button testID="project-board" label="Board" variant="outline" size={size()} onPress={() => view("board")} />
        <Button testID="project-files" label="Files" variant="outline" size={size()} onPress={() => view("files")} />
        <Button testID="project-memory" label="Memory" variant="outline" size={size()} onPress={() => view("memory")} />
      </View>
      <Scroll class="flex-1">
        <View class="gap-4 p-4">
          <If when={!store.online()}>
            <Mono tone="muted">Not connected: connect the machine to see this project.</Mono>
          </If>
          <If when={info() && !info()!.running}>
            <Mono size="xs" tone="muted">The team is not running on the host.</Mono>
          </If>
          <Section title="AGENTS" testID="project-agents">
            <If when={store.agents().length === 0}>
              <Mono size="xs" tone="muted">No agents.</Mono>
            </If>
            <Each of={store.agents()} key={(a) => a.id}>
              {(a) => {
                const task = () => tasks().find((t) => t.assignee === a().name && t.status !== "done" && t.status !== "cancelled");
                return (
                  <View
                    testID={`project-agent-${a().name}`}
                    role="button"
                    accessibilityLabel={`Open ${a().name}`}
                    onPress={() => props.shell.open({ kind: "agent", name: a().name, project: props.project, machine: props.machine })}
                    class={`flex-row items-center gap-2 rounded-sm px-2 hover:bg-accent ${touch() ? "h-11" : "h-7"}`}
                  >
                    <StatusGlyph status={agentStatusOf(a().status, store.panes().find((p) => p.agent?.name === a().name)?.agent?.status)} />
                    <Mono bold class="w-24" truncate>{a().name}</Mono>
                    <Mono size="xs" tone="muted" class="w-14">{a().kind ?? ""}</Mono>
                    <Mono size="xs" tone="muted" class="w-14">{a().role ?? ""}</Mono>
                    <Mono size="xs" tone="subtext" class="flex-1" truncate>{task()?.id ?? ""}</Mono>
                    <If when={a().context_used != null}>
                      <ContextMeter used={a().context_used!} />
                    </If>
                  </View>
                );
              }}
            </Each>
          </Section>
          <If when={approvals().length > 0}>
            <Section title="NEEDS YOU" testID="project-needs-you">
              <Each of={approvals()} key={(t) => t.id}>
                {(t) => (
                  <View testID={`project-approval-${t().id}`} class="min-h-7 flex-row items-center gap-2">
                    <TaskGlyph status="approval" />
                    <Mono class="flex-1" truncate>{`${t().id} awaiting approval`}</Mono>
                    <If when={store.canAct()}>
                      <Button
                        testID={`project-approve-${t().id}`}
                        label="Approve"
                        variant="primary"
                        size={size()}
                        busy={store.pending().includes(`reviewApprove:${t().id}`)}
                        onPress={() => store.reviewApprove(t().id).catch((e) => error.set(err(e)))}
                      />
                    </If>
                  </View>
                )}
              </Each>
            </Section>
          </If>
          <If when={error()}>
            <Mono size="xs" tone="error">{`✖ ${error()}`}</Mono>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

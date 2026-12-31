// Machine and project pages (§5.6), v3: plain rows on the background under small
// grey section labels (no bordered cards inside bordered panels), the same agent
// rows as the machines home, Board / Files / Memory as links. Team start/stop
// and Edit Team have no API in the store yet, so those actions are hidden
// (design principle 7).
import { effect, Scroll, signal, View } from "nsh";
import type { Store } from "../../store";
import { ActionButton, Banner, ConfirmDialog, type ConfirmSpec, Label, LetterAvatar, Pill, StatusIndicator, errorText } from "../../ui";
import type { ScreenProps } from "../types";
import { connLine, grantLine, hostRows, oldHostHint, pairingLine } from "./model";
import { AgentLineRow, InfoRow, SectionLabel, ServerIcon, TextLink } from "./parts";
import { agentLines, projectMeta } from "./rows";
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

const err = errorText;
/** Page column: the full content width, same side padding as the page header (phone: 16). */
const column = (touch: boolean) => `flex-col gap-5 ${touch ? "px-4 py-4" : "px-6 py-5"} w-full`;
/** A plain page row (no card): 32pt desktop, 44pt touch, hairline under it. */
const rowClass = (touch: boolean) => `${touch ? "min-h-11" : "min-h-8"} flex-row items-center gap-2 border-b border-hairline`;

function MachineDetail(props: ScreenProps & { machine: string }) {
  const store = props.store;
  const touch = () => props.shell.layout() === "mobile";
  const size = () => (touch() ? "lg" : "md") as "lg" | "md";
  const saved = () => store.machines().find((m) => m.name === props.machine) ?? null;
  const here = () => store.conn().machine === props.machine;
  const online = () => here() && store.online();
  const mode = () => (here() ? (store.mode() ?? saved()?.mode) : saved()?.mode);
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
      <View class="min-h-12 flex-row flex-wrap items-center gap-2 px-6 py-2">
        <ServerIcon />
        <Label size="lg" tone="strong">{props.machine}</Label>
        <If when={mode()}>
          <Label size="sm" tone="faint">{[mode(), saved()?.transport].filter(Boolean).join(" · ")}</Label>
        </If>
        <Label testID="machine-page-state" size="sm" tone="muted" class="flex-1" truncate>{connLine(store.conn(), props.machine)}</Label>
        <If
          when={online()}
          else={<ActionButton testID="machine-page-connect" label={here() ? "Reconnect" : "Connect"} kind="primary" size={size()} onPress={() => (here() ? store.reconnect() : store.connect(props.machine).catch((e) => error.set(err(e))))} />}
        >
          <ActionButton testID="machine-page-disconnect" label="Disconnect" kind="neutral" size={size()} onPress={() => store.disconnect()} />
        </If>
      </View>
      <Scroll class="flex-1">
        <View class={column(touch())}>
          <If when={!saved()}>
            <Label tone="muted">{`${props.machine} is not paired.`}</Label>
          </If>
          <If when={online()}>
            <If when={hint()}>
              <Banner testID="machine-page-old-host" tone="amber" title={hint()!} />
            </If>
            <If when={host() || store.grant()}>
              <SectionLabel title="Host" testID="machine-page-host">
                <Each of={host() ? hostRows(host()!) : []} key={(r) => r.label}>
                  {(r) => <InfoRow testID={`machine-host-${r().label}`} label={r().label} value={r().value} />}
                </Each>
                <If when={store.grant()}>
                  {(g) => <InfoRow testID="machine-host-grant" label="granted" value={grantLine(g())} />}
                </If>
              </SectionLabel>
            </If>
            <SectionLabel title="Projects" count={store.projects().length} testID="machine-page-projects">
              <If when={store.projects().length === 0}>
                <Label size="sm" tone="muted">No projects on this machine yet.</Label>
              </If>
              <Each of={store.projects()} key={(p) => p.name}>
                {(p) => (
                  <View testID={`page-project-${p().name}`} class={rowClass(touch())}>
                    <LetterAvatar name={p().name} size={20} />
                    <Label tone="strong" medium>{p().name}</Label>
                    <Label size="sm" tone="faint" class="flex-1" truncate>{p().path}</Label>
                    <Label size="sm" tone={p().running ? "text" : "faint"}>{p().running ? "team running" : "stopped"}</Label>
                    <ActionButton testID={`page-project-${p().name}-open`} label="Open" kind="ghost" trailing="›" size={touch() ? "lg" : "sm"} onPress={() => openProject(p().name)} />
                  </View>
                )}
              </Each>
            </SectionLabel>
            <If when={store.sessions()}>
              {(s) => (
                <SectionLabel
                  title="Sessions"
                  count={s().sessions.length}
                  testID="machine-page-sessions"
                  trailing={
                    <If when={manage()}>
                      <ActionButton testID="session-new" label="New session" kind="ghost" size="sm" onPress={() => dialog.set(createSessionSpec(store))} />
                    </If>
                  }
                >
                  <Each of={s().sessions} key={(x) => x.name}>
                    {(x) => (
                      <View testID={`session-${x().name}`} class={rowClass(touch())}>
                        <StatusIndicator status={x().running ? "done" : "idle"} />
                        <Label tone="strong" medium>{x().name}</Label>
                        <If when={x().name === store.session()}>
                          <Pill label="here" tone="blue" />
                        </If>
                        <If when={x().default}>
                          <Pill label="default" />
                        </If>
                        <Label size="sm" tone="muted" class="flex-1">{x().running ? "running" : "stopped"}</Label>
                        <If when={manage()}>
                          <ActionButton
                            testID={`session-${x().name}-rename`}
                            label="Rename…"
                            kind="ghost"
                            size={touch() ? "lg" : "sm"}
                            busy={store.pending().includes(`sessionRename:${x().name}`)}
                            onPress={() => dialog.set(renameSessionSpec(store, x().name))}
                          />
                          <If when={x().running}>
                            <ActionButton
                              testID={`session-${x().name}-kill`}
                              label="Kill…"
                              kind="ghost"
                              size={touch() ? "lg" : "sm"}
                              busy={store.pending().includes(`sessionKill:${x().name}`)}
                              onPress={() => dialog.set(killSessionSpec(store, x().name))}
                            />
                          </If>
                        </If>
                      </View>
                    )}
                  </Each>
                </SectionLabel>
              )}
            </If>
          </If>
          <If when={saved()}>
            {(m) => (
              <SectionLabel title="Pairing" testID="machine-page-pairing">
                <View class={rowClass(touch())}>
                  <Label size="sm" tone="muted" class="flex-1">{pairingLine(m())}</Label>
                  <If when={!confirm()}>
                    <ActionButton testID="machine-page-forget" label="Forget…" kind="ghost" size={touch() ? "lg" : "sm"} onPress={() => confirm.set(true)} />
                  </If>
                </View>
                <If when={confirm()}>
                  <Banner
                    tone="red"
                    title={`Forget ${props.machine}?`}
                    message="You will have to pair it again."
                    actions={
                      <>
                        <ActionButton label="Cancel" kind="neutral" size="sm" onPress={() => confirm.set(false)} />
                        <ActionButton testID="machine-page-forget-yes" label="Forget" kind="danger" size="sm" onPress={() => void forget()} />
                      </>
                    }
                  />
                </If>
              </SectionLabel>
            )}
          </If>
          <If when={error()}>
            <Label size="sm" tone="red">{error()!}</Label>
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
  const info = () => store.projects().find((p) => p.name === props.project) ?? null;
  const tasks = () => store.tasks();
  const done = () => tasks().filter((t) => t.status === "done").length;
  const approvals = () => tasks().filter((t) => t.status === "approval");
  const lines = () => agentLines(store, props.project);
  const error = signal<string | null>(null);
  const view = (v: "board" | "files" | "memory") => props.shell.open({ kind: "view", view: v, project: props.project });
  const meta = () =>
    [props.machine ? `on ${props.machine}` : null, info() ? projectMeta(store, info()!, lines().length) : null, info()?.path].filter(Boolean).join(" · ");
  const Links = () => (
    <View testID="project-links" class="flex-row items-center gap-1">
      <If when={tasks().length > 0}>
        <Label testID="project-progress" size="sm" tone="muted" class="mr-1">{`${done()}/${tasks().length} tasks`}</Label>
      </If>
      <TextLink testID="project-board" label="Board" onPress={() => view("board")} />
      <TextLink testID="project-files" label="Files" onPress={() => view("files")} />
      <TextLink testID="project-memory" label="Memory" onPress={() => view("memory")} />
    </View>
  );

  return (
    <View testID="project-page" class="flex-1 bg-background">
      {/* Desktop: one header line over the full-width column. Phone: name + meta, then the links on their own line (no "on…" truncation). */}
      <If
        when={touch()}
        else={
          <View class="min-h-12 flex-row items-center gap-2 border-b border-hairline px-6 py-2">
            <LetterAvatar name={props.project} size={20} />
            <Label size="lg" tone="strong">{props.project}</Label>
            <Label testID="project-meta" size="sm" tone="faint" class="flex-1" truncate>{meta()}</Label>
            <Links />
          </View>
        }
      >
        <View class="flex-col gap-1 border-b border-hairline px-4 py-2">
          <View class="flex-row items-center gap-2">
            <LetterAvatar name={props.project} size={20} />
            <Label size="lg" tone="strong">{props.project}</Label>
          </View>
          <Label testID="project-meta" size="sm" tone="faint">{meta()}</Label>
          <Links />
        </View>
      </If>
      <Scroll class="flex-1">
        <View class={column(touch())}>
          <If when={!store.online()}>
            <Label tone="muted">Not connected: connect the machine to see this project.</Label>
          </If>
          <If when={info() && !info()!.running}>
            <Label size="sm" tone="muted">The team is not running on the host.</Label>
          </If>
          <If when={approvals().length > 0}>
            <SectionLabel title="Needs you" count={approvals().length} testID="project-needs-you">
              <Each of={approvals()} key={(t) => t.id}>
                {(t) => (
                  <View testID={`project-approval-${t().id}`} class={rowClass(touch())}>
                    <Pill label="Approval" tone="amber" />
                    <Label tone="strong" medium>{t().id}</Label>
                    <Label class="flex-1" tone="muted" truncate>{[t().title, t().assignee].filter(Boolean).join(" · ")}</Label>
                    <If when={store.canAct()}>
                      <ActionButton
                        testID={`project-approve-${t().id}`}
                        label="Approve"
                        kind="primary"
                        size="md"
                        busy={store.pending().includes(`reviewApprove:${t().id}`)}
                        onPress={() => store.reviewApprove(t().id).catch((e) => error.set(err(e)))}
                      />
                    </If>
                  </View>
                )}
              </Each>
            </SectionLabel>
          </If>
          <SectionLabel title="Agents" count={lines().length} testID="project-agents">
            <If when={lines().length === 0}>
              <Label size="sm" tone="muted">No agents.</Label>
            </If>
            {/* Mobile: the same inset card as the machines home; desktop: plain rows. */}
            <View class={touch() ? "flex-col overflow-hidden rounded-[12px] bg-surface" : "flex-col"}>
              <Each of={lines()} key={(l) => l.name}>
                {(l, i) => (
                  <AgentLineRow
                    testID={`project-agent-${l().name}`}
                    line={l()}
                    touch={touch()}
                    last={touch() && i() === lines().length - 1}
                    onPress={() => props.shell.open({ kind: "agent", name: l().name, pane: l().pane?.id ?? null, project: props.project, machine: props.machine })}
                  />
                )}
              </Each>
            </View>
          </SectionLabel>
          <If when={error()}>
            <Label size="sm" tone="red">{error()!}</Label>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

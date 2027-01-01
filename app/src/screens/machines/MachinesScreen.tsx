// Machines (§6.5 mobile tab root, desktop view, and the route when nothing is
// connected), v3 (design/previews/v3/mobile-01-machines.png): a large title and
// the jump search, then per machine a header and, once connected, each project
// as a section label over an inset card of agent rows. Unconnected machines are
// a muted card. Pairing (a link under the list) and forget live here too. On the
// phone the settings gear sits beside the title (shell.openSettings).
import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { Machine, Project, Store } from "../../store";
import { ActionButton, Banner, ConfirmDialog, type ConfirmSpec, Icon, InsetCard, Label, LetterAvatar, RoundButton, errorText } from "../../ui";
import type { ScreenProps, ShellApi } from "../types";
import { AddMachine } from "./AddMachine";
import { connLine, connProblem, day, machineSlug, isStdio, machineKind, machineMeta, machineTarget, sortMachines, transportTag } from "./model";
import { AgentLineRow, IconButton, MoreDots, ServerIcon, StdioProblem, TransportTag } from "./parts";
import { agentLines, ago, isOpenProject, projectGroups, projectMeta } from "./rows";
import { ThemeSetting } from "../../settings";

export function MachinesScreen(props: ScreenProps) {
  const store = props.store;
  const pairing = signal(false);
  const touch = () => props.shell.layout() === "mobile";
  const showPairing = () => pairing() || store.machines().length === 0;

  // The branch in the current project's label comes from git status.
  effect(() => {
    if (store.online() && store.currentProject() && !store.gitStatus()) store.refreshGit().catch(() => {});
  });
  // Agent counts of every project (throttled in the store): re-read when the page shows or the list changes.
  effect(() => {
    if (store.online() && store.projects().length > 0) void store.refreshProjectTeams();
  });

  return (
    <View testID="screen-machines" class="flex-1 bg-background">
      <Scroll class="flex-1">
        <View class={`flex-col gap-3 px-4 pb-6 ${touch() ? "pt-4" : "pt-6"} ${touch() ? "" : "max-w-[720px] w-full self-center"}`}>
          {/* One line: the large title and (phone) the settings gear beside it; pairing a machine is a link under the list. */}
          <View class="min-h-10 flex-row items-center justify-between">
            <Label testID="machines-title" size="title" tone="strong">Machines</Label>
            <If when={props.shell.openSettings}>
              <RoundButton testID="mobile-settings" label="Settings" onPress={() => props.shell.openSettings?.()}>
                <Icon name="gear" tone="text" />
              </RoundButton>
            </If>
          </View>
          <BaseButton
            testID="machines-search"
            accessibilityLabel="Jump to an agent, task or file"
            onPress={() => props.shell.openPalette()}
            class="h-10 flex-row items-center gap-2 rounded-[10px] bg-surface px-3 hover:bg-raised"
          >
            <Icon name="search" tone="faint" />
            <Label tone="faint" truncate>Jump to an agent, task or file…</Label>
          </BaseButton>

          {/* Background work that failed (polling, other projects' reads): a quiet line, never a toast. */}
          <If when={store.backgroundError()}>
            <View testID="machines-background-error" class="flex-row items-center gap-2 px-1">
              <Label testID="machines-background-error-text" size="sm" tone="faint" class="flex-1" truncate>
                {backgroundLine(store.backgroundError()!)}
              </Label>
              <ActionButton testID="machines-background-error-clear" label="Clear" kind="ghost" size="sm" onPress={() => store.clearBackgroundError()} />
            </View>
          </If>

          <If when={showPairing()}>
            <AddMachine
              store={store}
              touch={touch()}
              onDone={() => pairing.set(false)}
              onCancel={store.machines().length > 0 ? () => pairing.set(false) : undefined}
            />
          </If>
          <Each of={sortMachines(store.machines())} key={(m) => m.name}>
            {(m) => <MachineSection store={store} shell={props.shell} machine={m()} touch={touch()} />}
          </Each>
          <If when={store.machines().length > 0 && !pairing()}>
            <View class="flex-row pt-1">
              <ActionButton testID="machines-pair" label="Add machine…" kind="ghost" size={touch() ? "lg" : "md"} onPress={() => pairing.set(true)} />
            </View>
          </If>
          {/* Desktop Settings (⌘,, the palette, ≡, the sidebar footer open this page): the phone has its own sheet (openSettings). */}
          <If when={!props.shell.openSettings}>
            <View testID="machines-settings" class="flex-col gap-2 pt-4">
              <Label size="sm" tone="muted" medium>Settings</Label>
              <InsetCard padded>
                <ThemeSetting testID="machines-theme" />
              </InsetCard>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

/** The quiet background-error line: "Background: <error> · 3× · 2m". */
export function backgroundLine(e: { text: string; at: number; count: number }, now = Date.now()): string {
  const when = ago(e.at, now);
  return ["Background: " + (errorText(e.text) || e.text), e.count > 1 ? `${e.count}×` : "", when].filter(Boolean).join(" · ");
}

/** A drawn magnifier (circle + handle). */

/** One saved machine: header (icon, name, mode · transport, ⋯), then its projects or a muted card. */
function MachineSection(props: { store: Store; shell: ShellApi; machine: Machine; touch: boolean }) {
  const store = props.store;
  const menu = signal(false);
  const confirm = signal(false);
  const rename = signal<ConfirmSpec | null>(null);
  const busy = signal(false);
  const error = signal<string | null>(null);
  const otherOpen = signal(false);
  const groups = () => projectGroups(store);
  const name = () => props.machine.name;
  /** testIDs: the name with spaces and symbols as dashes ("This computer" → this-computer). */
  const id = () => machineSlug(name());
  const here = () => store.conn().machine === name();
  const online = () => here() && store.online();
  const mode = () => (here() ? (store.mode() ?? props.machine.mode) : props.machine.mode);
  const size = () => (props.touch ? "lg" : "md");
  /** The unsaved "This computer": no rename / forget until first use saves it. */
  const builtin = () => props.machine.store === "builtin";
  const stdio = () => isStdio(props.machine);
  const problem = () => connProblem(store.conn(), props.machine);
  const host = () => machineTarget(props.machine) ?? (machineKind(props.machine) === "local" ? "this computer" : name());

  // "Install jonggrang on <host>" (0.53 `jonggrang machine install`): ssh machines only.
  const installTarget = () => (machineKind(props.machine) === "ssh" && store.canMachineInstall() ? machineTarget(props.machine) : null);
  const connect = () => {
    error.set(null);
    menu.set(false);
    (here() ? Promise.resolve(store.reconnect()) : store.connectMachine(props.machine)).catch((e) => error.set(errorText(e)));
  };
  const renameSpec = (): ConfirmSpec => ({
    title: `Rename ${name()}`,
    confirmLabel: "Rename",
    fields: [{ id: "name", label: "Name", value: name(), required: true }],
    run: async (v) => {
      const n = v.name.trim();
      if (n !== name()) await store.renameMachine(name(), n);
    },
  });
  const forget = async () => {
    busy.set(true);
    try {
      await store.forget(name());
    } catch (e) {
      error.set(errorText(e));
    } finally {
      busy.set(false);
      confirm.set(false);
      // The list is the truth even when forget reported an error after removing it.
      void store.refreshMachines();
    }
  };
  const mutedLine = () =>
    [
      builtin() && !here() ? "jonggrang on this computer" : connLine(store.conn(), name()),
      props.machine.expires ? `paired until ${day(props.machine.expires)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <View testID={`machine-${id()}`} class="flex-col gap-2 pt-2">
      <View class="h-8 flex-row items-center gap-2">
        <ServerIcon />
        <Label size="lg" tone="strong" truncate>{name()}</Label>
        <TransportTag testID={`machine-${id()}-tag`} label={transportTag(props.machine)} />
        <Label testID={`machine-${id()}-meta`} size="sm" tone="faint" class="flex-1" truncate>{machineMeta(props.machine, mode())}</Label>
        <IconButton testID={`machine-${id()}-more`} label={`${name()} actions`} onPress={() => menu.set(!menu())}>
          <MoreDots />
        </IconButton>
      </View>

      <If when={menu() && !confirm()}>
        <View testID={`machine-${id()}-menu`} class="flex-row flex-wrap items-center gap-2">
          <ActionButton testID={`machine-${id()}-open`} label="Machine info" kind="neutral" size={size()} onPress={() => props.shell.open({ kind: "machine", name: name() })} />
          <If when={online()}>
            <ActionButton testID={`machine-${id()}-disconnect`} label="Disconnect" kind="neutral" size={size()} onPress={() => { menu.set(false); store.disconnect(); }} />
          </If>
          <If when={here() && !online()}>
            <ActionButton testID={`machine-${id()}-reconnect`} label="Reconnect" kind="neutral" size={size()} onPress={connect} />
          </If>
          <If when={!builtin()}>
            <ActionButton testID={`machine-${id()}-rename`} label="Rename…" kind="neutral" size={size()} onPress={() => { menu.set(false); rename.set(renameSpec()); }} />
            <ActionButton testID={`machine-${id()}-forget`} label="Forget…" kind="ghost" size={size()} onPress={() => confirm.set(true)} />
          </If>
        </View>
      </If>

      <If when={confirm()}>
        <Banner
          testID={`machine-${id()}-confirm`}
          tone="red"
          title={`Forget ${name()}?`}
          message={stdio() ? "You can add it again any time." : "You will have to pair it again."}
          actions={
            <>
              <ActionButton testID={`machine-${id()}-forget-no`} label="Cancel" kind="neutral" size="sm" onPress={() => confirm.set(false)} />
              <ActionButton testID={`machine-${id()}-forget-yes`} label="Forget" kind="danger" size="sm" busy={busy()} onPress={() => void forget()} />
            </>
          }
        />
      </If>

      <If
        when={online()}
        else={
          <InsetCard testID={`machine-${id()}-card`} padded class="flex-col gap-2">
            <View class="flex-row items-center gap-3">
              <Label testID={`machine-${id()}-state`} size="sm" tone="muted" class="flex-1">{mutedLine()}</Label>
              <ActionButton testID={`machine-${id()}-connect`} label={here() ? "Reconnect" : "Connect"} kind="neutral" size={props.touch ? "lg" : "md"} onPress={connect} />
            </View>
            <If when={problem()}>
              {(p) => (
                <StdioProblem
                  testID={`machine-${id()}-problem`}
                  problem={p()}
                  host={host()}
                  onInstall={installTarget() ? () => store.machineInstall(installTarget()!) : undefined}
                  onInstalled={connect}
                />
              )}
            </If>
          </InsetCard>
        }
      >
        <View testID={`machine-${id()}-projects`} class="flex-col gap-2">
          <If when={store.projects().length === 0}>
            <InsetCard padded>
              <Label size="sm" tone="muted">No projects on this machine yet.</Label>
            </InsetCard>
          </If>
          <Each of={groups().active} key={(p) => p.path || p.name}>
            {(p) => <ProjectSection store={store} shell={props.shell} machine={name()} project={p()} touch={props.touch} />}
          </Each>
          <If when={groups().other.length > 0}>
            <BaseButton
              testID={`machine-${id()}-other`}
              accessibilityLabel={`Other projects (${groups().other.length})`}
              onPress={() => otherOpen.set(!otherOpen())}
              class={`flex-row items-center gap-1.5 ${props.touch ? "min-h-11" : "min-h-7"}`}
            >
              <Icon name={otherOpen() ? "chevron-down" : "chevron"} size={14} />
              <Label size="sm" tone="muted" medium>{`Other projects (${groups().other.length})`}</Label>
            </BaseButton>
            <If when={otherOpen()}>
              <View testID={`machine-${id()}-other-list`} class="flex-col gap-1.5">
                <Each of={groups().other} key={(p) => p.path || p.name}>
                  {(p) => <ProjectSection store={store} shell={props.shell} machine={name()} project={p()} touch={props.touch} />}
                </Each>
              </View>
            </If>
          </If>
        </View>
      </If>

      <If when={error()}>
        <Label testID={`machine-${id()}-error`} size="sm" tone="red">{error()!}</Label>
      </If>
      <ConfirmDialog testID={`machine-${id()}-rename-dialog`} spec={rename()} onClose={() => rename.set(null)} />
    </View>
  );
}

/** A project on the connected machine: section label (avatar, name, branch · N agents, ⊕, chevron) and its agents. */
function ProjectSection(props: { store: Store; shell: ShellApi; machine: string; project: Project; touch: boolean }) {
  const store = props.store;
  const open = signal(true);
  const dialog = signal<ConfirmSpec | null>(null);
  const name = () => props.project.name;
  const lines = () => agentLines(store, props.project);
  const current = () => isOpenProject(store, props.project);
  const canAdd = () => current() && store.canAct() && store.supports("agent_add");

  const openProject = () => {
    // By root: names repeat across folders.
    void store.setProject(props.project.path || name()).catch(() => {});
    props.shell.open({ kind: "project", name: name(), machine: props.machine });
  };
  const addSpec = (): ConfirmSpec => ({
    title: `New agent in ${name()}`,
    message: "Starts an agent on the host's team.",
    confirmLabel: "Add",
    fields: [
      { id: "role", label: "Role", value: "worker", required: true },
      { id: "harness", label: "Harness", placeholder: "claude" },
    ],
    run: async (v) => {
      await store.agentAdd({ role: v.role.trim(), harness: v.harness.trim() || undefined });
    },
  });

  return (
    <View testID={`project-${name()}-section`} class="flex-col gap-1.5">
      <View class="h-8 flex-row items-center gap-2">
        <BaseButton
          testID={`project-${name()}`}
          accessibilityLabel={`Open ${name()}`}
          onPress={openProject}
          class={`flex-1 flex-row items-center gap-2 ${props.touch ? "min-h-11" : "min-h-7"}`}
        >
          <LetterAvatar name={name()} size={20} />
          <Label tone="strong" medium>{name()}</Label>
          <Label testID={`project-${name()}-meta`} size="sm" tone="faint" class="flex-1" truncate>{projectMeta(store, props.project, lines().length)}</Label>
        </BaseButton>
        <If when={canAdd()}>
          <IconButton testID={`project-${name()}-add`} label={`Add an agent to ${name()}`} onPress={() => dialog.set(addSpec())}>
            <View class="h-4 w-4 items-center justify-center rounded-full border-[1.5px] border-muted-foreground">
              <Text class="font-sans text-[11px] leading-[12px] text-muted-foreground">+</Text>
            </View>
          </IconButton>
        </If>
        <If when={lines().length > 0}>
          <IconButton testID={`project-${name()}-toggle`} label={open() ? `Collapse ${name()}` : `Expand ${name()}`} onPress={() => open.set(!open())}>
            <Icon name={open() ? "chevron-down" : "chevron"} size={14} />
          </IconButton>
        </If>
      </View>
      <If when={open() && lines().length > 0}>
        <InsetCard testID={`project-${name()}-agents`}>
          <Each of={lines()} key={(l) => l.name}>
            {(l, i) => (
              <AgentLineRow
                testID={`home-agent-${name()}-${l().name}`}
                line={l()}
                touch={props.touch}
                last={i() === lines().length - 1}
                onPress={() => props.shell.open({ kind: "agent", name: l().name, pane: l().pane?.id ?? null, project: name(), machine: props.machine })}
              />
            )}
          </Each>
        </InsetCard>
      </If>
      <ConfirmDialog testID={`project-${name()}-dialog`} spec={dialog()} onClose={() => dialog.set(null)} />
    </View>
  );
}

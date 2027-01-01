// First run / connect (v4 §3.6, design/previews/v4/07-first-run.png): the
// desktop screen while no project is open. A centred 600-wide "Connect a
// machine" card: three tiles (Use this computer, the default / SSH / Pair), the
// live checklist (reachable → jonggrang found → project chosen, picked inline
// with agent counts → agent logins), each failing step with one line and its
// fix command (Copy, Run in terminal). Re-check, and checks re-run when the
// window gets the focus. Footer: Continue without <harness> when the failure is
// partial, Open app ⏎. Recent machines under the card. The shell mounts it
// (no sidebar); the full Machines screen stays reachable from settings. The
// SSH form and pairing are the machines screen's own (SshSetup, Pairing).
import { cleanup, Clipboard, computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { currentWindow } from "nsh/desktop";
import type { Machine, Project, Store } from "../../store";
import { ActionButton, HarnessIcon, Icon, type IconName, Label, LetterAvatar, Mono, Spinner, V3_RADIUS, type V3Tone } from "../../ui";
import type { NavItem, ShellApi } from "../types";
import { SshSetup } from "../machines/AddMachine";
import { machineConn, machineKind, machineSlug, machineTarget, sortMachines, transportTag } from "../machines/model";
import { Pairing } from "../machines/Pairing";
import { ServerIcon } from "../machines/parts";
import {
  byActivity,
  canOpen,
  checklist,
  defaultProject,
  distinctParent,
  hostLabel,
  harnessLogins,
  lastUsed,
  newProjectCommand,
  newProjectName,
  partialFailures,
  pickerProjects,
  PICKER_CAP,
  shortPath,
  stepIcon,
  teamHarnesses,
  type CheckInput,
  type Choice,
  type HarnessLogin,
  type Step,
  type StepState,
} from "./model";

export interface FirstRunProps {
  store: Store;
  shell: ShellApi;
  /** Open app: default scopes the store to the project and opens it. */
  onOpen?: (project: string | null, machine: string) => void;
  /** Runs a fix command in a terminal on that machine. Without it the button is hidden (Copy stays). */
  runInTerminal?: (command: string, machine: Machine | null) => Promise<void> | void;
  /** Projects per recent machine, as the shell remembers them (the host lists only the connected one's). */
  recentProjects?: (machine: string) => string[];
  /** Check this saved machine first (the one a relaunch failed on, or the connected one for "Connect another machine"); no redial. */
  initialMachine?: string | null;
  /** Why the app did not open the last project by itself, over the checks. */
  notice?: string | null;
  /** Where that machine's jonggrang binary is, when known. */
  jonggrangPath?: (machine: Machine) => string | null;
}

const TILES: { id: Choice; title: string; sub: string; icon: IconName }[] = [
  { id: "local", title: "Use this computer", sub: "Local socket, no setup", icon: "laptop" },
  { id: "ssh", title: "SSH", sub: "user@host", icon: "terminal" },
  { id: "pair", title: "Pair", sub: "QR, ticket or URI", icon: "qr-code" },
];

const STEP_TONE: Record<StepState, V3Tone> = { ok: "green", running: "blue", pending: "faint", warn: "amber", error: "red" };

export function FirstRun(props: FirstRunProps) {
  const store = props.store;
  const desktopBuild = () => store.stdioSupported() !== false;
  const choice = signal<Choice>(desktopBuild() ? "local" : "pair");
  /** The ssh / paired machine the checks are about (the local one is found by kind). */
  const picked = signal<Machine | null>(null);
  /** Show the ssh form again over a chosen ssh machine. */
  const sshForm = signal(false);
  const picks = signal<string | null>(null);
  const skipped = signal<string[]>([]);
  const copied = signal<string | null>(null);
  const runError = signal<string | null>(null);
  const latency = signal<number | null>(null);
  const hostLoading = signal(false);
  /** The machine last dialled by this screen, so a failure is not retried in a loop. */
  let dialled: string | null = null;

  effect(() => {
    if (!desktopBuild() && choice() !== "pair") choice.set("pair");
  });
  // Start on the given machine (once it is in the saved list): its checks, no second dial.
  let initialDone = !props.initialMachine;
  effect(() => {
    if (initialDone) return;
    const m = store.machines().find((x) => x.name === props.initialMachine);
    if (!m) return;
    initialDone = true;
    untracked(() => {
      const k = machineKind(m);
      dialled = m.name;
      choice.set(k === "local" ? "local" : k === "ssh" ? "ssh" : "pair");
      picked.set(m);
    });
  });

  const localMachine = computed(() => store.machines().find((m) => machineKind(m) === "local") ?? null);
  const connected = computed(() => store.machines().find((m) => m.name === store.conn().machine) ?? null);
  const target = computed<Machine | null>(() => {
    const c = choice();
    if (c === "local") return localMachine();
    const want = (m: Machine | null) => (m && (c === "ssh" ? machineKind(m) === "ssh" : machineKind(m) === "iroh" || machineKind(m) === "lite") ? m : null);
    return want(picked()) ?? want(connected());
  });
  const here = () => target() !== null && store.conn().machine === target()!.name;
  const online = () => here() && store.online();

  const dial = (m: Machine, force = false) => {
    if (!force && dialled === m.name) return;
    dialled = m.name;
    if (store.conn().machine === m.name && (store.online() || store.conn().state === "connecting")) return;
    const run = store.conn().machine === m.name && !force ? Promise.resolve(store.reconnect()) : store.connectMachine(m);
    Promise.resolve(run).catch(() => {});
  };

  // Use this computer: connect as soon as it is chosen (and found).
  effect(() => {
    const m = target();
    if (m && choice() === "local") untracked(() => dial(m));
  });

  /** host_info, timed: the version for "jonggrang found" and the latency for "Reachable". */
  const readHost = async () => {
    if (!online() || !store.supports("host_info")) return;
    hostLoading.set(true);
    const t0 = Date.now();
    try {
      await store.backend.hostInfo();
      latency.set(Date.now() - t0);
    } catch {
      latency.set(null);
    } finally {
      hostLoading.set(false);
    }
  };
  effect(() => {
    if (online()) untracked(() => void readHost());
  });
  /** The project list counts as read once a snapshot finished (or projects arrived). */
  const projectsRead = () => online() && (store.projects().length > 0 || !store.loading());
  // Agent counts of every project on the machine.
  effect(() => {
    if (online() && store.projects().length > 0) void store.refreshProjectTeams();
  });
  /** The project the user picked (by root: names repeat across folders), else the default (v6 F9:
   * the most recently used running one, the team just started; else the open one, else the newest). */
  const chosenProject = computed<Project | null>(() => {
    const list = online() ? store.projects() : [];
    const p = picks();
    const picked = p ? list.find((x) => (x.path || x.name) === p) : undefined;
    if (picked) return picked;
    const newest = [...list].sort(byActivity)[0];
    if (newest?.running) return newest;
    const root = store.projectRoot();
    const open = root ? list.find((x) => x.path === root) : undefined;
    if (open) return open;
    const name = defaultProject(list, store.currentProject());
    return list.find((x) => x.name === name) ?? null;
  });
  const chosen = computed(() => chosenProject()?.name ?? null);
  /** What the store is told to open: the chosen project's root. */
  const chosenRef = () => {
    const c = chosenProject();
    return c ? c.path || c.name : null;
  };

  const recheck = () => {
    runError.set(null);
    const m = target();
    if (choice() === "local" && !m) {
      void store.refreshMachines();
      return;
    }
    if (!m) return;
    if (online()) {
      void store.refreshMachines();
      void store.refreshAll().then(() => store.refreshProjectTeams(true));
      void store.refreshHarnesses().catch(() => {});
      void readHost();
    } else dial(m, true);
  };

  // Checks re-run when the window gets the focus.
  try {
    const off = currentWindow().on("focusChange", (e) => {
      if (e.focused) recheck();
    });
    cleanup(off);
  } catch {
    // No window (tests, phones): Re-check only.
  }

  const harnesses = computed(() => {
    const p = chosen();
    if (!p) return [] as string[];
    const team = store.currentProject() === p && store.board() ? store.agents() : (store.projectTeams()[p]?.agents ?? []);
    return teamHarnesses(team as { harness?: string | null; kind?: string | null }[]);
  });
  // harness_status (0.50) reports installed / logged in; an older host leaves every harness "unknown".
  const logins = computed<HarnessLogin[]>(() => harnessLogins(harnesses(), online() ? store.harnesses() : null));

  const input = computed<CheckInput>(() => ({
    machine: target(),
    conn: store.conn(),
    host: online() ? store.hostInfo() : null,
    hostLoading: hostLoading() || (online() && store.supports("host_info") && !store.hostInfo() && latency() === null),
    hostUnsupported: online() && !store.supports("host_info"),
    latencyMs: latency(),
    projects: online() && projectsRead() ? store.projects() : null,
    chosen: chosen(),
    logins: logins(),
    skipped: skipped(),
    localMissing: choice() === "local" && desktopBuild() && !localMachine(),
    jonggrangPath: target() && props.jonggrangPath ? props.jonggrangPath(target()!) : null,
  }));
  // The picker: the 5 most relevant projects, then "Show all N" with a filter field.
  const showAll = signal(false);
  const filter = signal("");
  const picker = computed(() =>
    pickerProjects(store.projects(), chosenRef(), { expanded: showAll(), filter: filter() }),
  );
  /** New project… (v6 F9): the inline name field, and the command it builds. */
  const newForm = signal(false);
  const newName = signal("");
  const newCheck = computed(() => newProjectName(newName()));
  const steps = computed(() => checklist(input()));
  const partial = computed(() => partialFailures(input()));
  const ready = () => canOpen(steps());

  const open = () => {
    if (!ready()) return;
    const m = target();
    if (!m) return;
    const p = chosen();
    const ref = chosenRef();
    if (props.onOpen) return props.onOpen(ref, m.name);
    void store.setProject(ref).catch(() => {});
    const item: NavItem = p ? { kind: "project", name: p, machine: m.name } : { kind: "view", view: "board" };
    props.shell.open(item, "pin");
  };

  const copy = (cmd: string) => {
    void Clipboard.writeText(cmd).then(
      () => copied.set(cmd),
      () => copied.set(null),
    );
  };
  const runFix = (cmd: string) => {
    runError.set(null);
    Promise.resolve(props.runInTerminal?.(cmd, target())).catch((e) => runError.set(String(e instanceof Error ? e.message : e)));
  };

  const pickTile = (c: Choice) => {
    choice.set(c);
    sshForm.set(false);
    runError.set(null);
  };
  const pickRecent = (m: Machine) => {
    const k = machineKind(m);
    choice.set(k === "local" ? "local" : k === "ssh" ? "ssh" : "pair");
    picked.set(m);
    sshForm.set(false);
    dial(m, true);
  };

  const recent = () => sortMachines(store.machines()).filter((m) => m.store !== "builtin");
  const showSshForm = () => choice() === "ssh" && (sshForm() || !target());
  const showPairing = () => choice() === "pair" && !target();

  return (
    <View
      testID="screen-firstrun"
      class="flex-1 bg-background"
      onKeyDown={(e) => {
        // The SSH and pairing forms take Enter themselves (connect / pair): never open the old host from there.
        if (e.key === "Enter" && !e.modifiers.shift && !showSshForm() && !showPairing() && !newForm()) open();
      }}
    >
      <Scroll class="flex-1">
        <View class="w-full max-w-[600px] flex-col gap-4 self-center px-4 pb-10 pt-16 lg:pt-[120px]">
          <View class="flex-col items-center gap-1.5">
            <Label testID="firstrun-title" size="xl" tone="strong">Connect a machine</Label>
            <Label testID="firstrun-intro" size="sm" tone="muted">jonggrang runs your agents on a machine. Pick where, and we'll check it step by step.</Label>
          </View>

          <View testID="firstrun-card" class={`flex-col gap-3 bg-surface p-4 ${V3_RADIUS.card}`}>
            <View class="flex-row gap-2">
              <Each of={TILES.filter((t) => t.id === "pair" || desktopBuild())} key={(t) => t.id}>
                {(t) => <Tile id={t().id} title={t().title} sub={t().sub} icon={t().icon} active={choice() === t().id} onPress={() => pickTile(t().id)} />}
              </Each>
            </View>

            <If when={showSshForm()}>
              <SshSetup
                store={store}
                onDone={(m) => {
                  picked.set(m);
                  sshForm.set(false);
                }}
                onCancel={target() ? () => sshForm.set(false) : undefined}
              />
            </If>
            <If when={showPairing()}>
              <Pairing
                store={store}
                onPaired={(m) => {
                  picked.set(m);
                  dial(m, true);
                }}
              />
            </If>

            <If when={props.notice && !showSshForm() && !showPairing()}>
              <View testID="firstrun-notice" class={`flex-row items-center gap-2 bg-tone-amber-bg px-3 py-2 ${V3_RADIUS.row}`}>
                <Icon name="circle-alert" size={14} tone="amber" />
                <Label size="sm" tone="amber" class="flex-1">{`Couldn't reopen your last project. ${props.notice ?? ""}`}</Label>
              </View>
            </If>
            <If when={!showSshForm() && !showPairing()}>
              <View class="flex-col">
                <View class="h-8 flex-row items-center gap-2">
                  <Label size="xs" tone="muted">CHECKS</Label>
                  <Label testID="firstrun-checks-host" size="sm" tone="faint" class="flex-1" truncate>
                    {[hostLabel(target()), online() ? store.hostInfo()?.host : null].filter(Boolean).join(" · ")}
                  </Label>
                  <If when={choice() === "ssh" && target()}>
                    <ActionButton testID="firstrun-ssh-change" label="Other host…" kind="ghost" size="sm" onPress={() => sshForm.set(true)} />
                  </If>
                  <ActionButton testID="firstrun-recheck" label="Re-check" icon="refresh" kind="ghost" size="sm" onPress={recheck} />
                </View>
                <Each of={steps()} key={(s) => s.id}>
                  {(s) => (
                    <StepRow
                      step={s()}
                      copied={copied() === s().fix}
                      onCopy={copy}
                      onRun={props.runInTerminal ? runFix : undefined}
                      logins={s().id === "logins" && s().state !== "pending" ? logins() : []}
                      skipped={skipped()}
                    >
                      <If when={s().id === "project" && online() && projectsRead() && store.projects().length > 0}>
                        <View testID="firstrun-projects" class="flex-col gap-0.5 pl-7">
                          <If when={showAll()}>
                            <Input
                              testID="firstrun-project-filter"
                              value={filter()}
                              placeholder={`Filter ${picker().total} projects`}
                              accessibilityLabel="Filter projects"
                              onChange={(e) => filter.set(e.value)}
                              class={`mb-1 h-7 bg-background px-2 font-sans text-[13px] text-foreground ${V3_RADIUS.row}`}
                            />
                          </If>
                          {/* Expanded, the rows scroll on their own so Agent logins and Open app stay in view (v6 F9). */}
                          <Scroll testID="firstrun-project-list" class={showAll() ? "max-h-[232px]" : ""}>
                            <Each of={picker().shown} key={(p) => p.path || p.name}>
                              {(p) => (
                                <ProjectRow
                                  store={store}
                                  project={p()}
                                  where={distinctParent(p(), store.projects())}
                                  active={chosenProject() === p()}
                                  onPress={() => picks.set(p().path || p().name)}
                                />
                              )}
                            </Each>
                          </Scroll>
                          <If when={showAll() && picker().shown.length === 0}>
                            <Label testID="firstrun-project-none" size="sm" tone="faint" class="px-2 py-1">{`No project matches "${filter()}"`}</Label>
                          </If>
                          <If when={picker().more}>
                            <BaseButton
                              testID="firstrun-project-more"
                              accessibilityLabel={`Show all ${picker().total} projects`}
                              onPress={() => showAll.set(true)}
                              class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} hover:bg-raised`}
                            >
                              <Label size="sm" tone="blue">{`Show all ${picker().total}`}</Label>
                              <Icon name="chevron-down" size={12} tone="blue" />
                            </BaseButton>
                          </If>
                          <If when={showAll() && picker().total > PICKER_CAP}>
                            <BaseButton
                              testID="firstrun-project-less"
                              accessibilityLabel="Show fewer projects"
                              onPress={() => {
                                showAll.set(false);
                                filter.set("");
                              }}
                              class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} hover:bg-raised`}
                            >
                              <Label size="sm" tone="muted">Show fewer</Label>
                            </BaseButton>
                          </If>
                          <NewProject
                            open={newForm()}
                            name={newName()}
                            check={newCheck()}
                            copied={copied()}
                            onOpen={() => newForm.set(true)}
                            onClose={() => {
                              newForm.set(false);
                              newName.set("");
                            }}
                            onName={(v) => newName.set(v)}
                            onCopy={copy}
                            onRun={props.runInTerminal ? runFix : undefined}
                          />
                        </View>
                      </If>
                    </StepRow>
                  )}
                </Each>
                <If when={runError()}>
                  <Label testID="firstrun-run-error" size="sm" tone="red">{runError()!}</Label>
                </If>
              </View>
            </If>

            <View class="min-h-10 flex-row items-center gap-3 border-t border-hairline pt-3">
              <Label size="sm" tone="faint" class="flex-1" truncate>Checks re-run when the window gets focus</Label>
              <Each of={partial()} key={(h) => h}>
                {(h) => <ActionButton testID={`firstrun-skip-${h()}`} label={`Continue without ${h()}`} kind="ghost" size="md" onPress={() => skipped.set([...skipped(), h()])} />}
              </Each>
              <ActionButton testID="firstrun-open" label="Open app" trailing="⏎" kind="primary" size="md" disabled={!ready()} onPress={open} />
            </View>
          </View>

          <If when={recent().length > 0}>
            <View testID="firstrun-recent" class="flex-col gap-1.5">
              <Label size="xs" tone="muted">RECENT</Label>
              <Each of={recent()} key={(m) => m.name}>
                {(m) => <RecentRow store={store} machine={m()} projects={props.recentProjects?.(m().name) ?? []} onPress={() => pickRecent(m())} />}
              </Each>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

/** A choice tile: icon + title over a muted subtitle; the chosen one is outlined blue. */
function Tile(props: { id: Choice; title: string; sub: string; icon: IconName; active: boolean; onPress: () => void }) {
  return (
    <BaseButton
      testID={`firstrun-tile-${props.id}`}
      accessibilityLabel={props.title}
      selected={props.active}
      onPress={props.onPress}
      class={`flex-1 flex-col gap-1 px-3 py-2.5 ${V3_RADIUS.row} ${props.active ? "border border-tone-blue bg-tone-blue/10" : "border border-transparent bg-raised hover:bg-raised/80"}`}
    >
      <View class="flex-row items-center gap-2">
        <Icon name={props.icon} size={14} tone={props.active ? "blue" : "muted"} />
        <Label tone="strong" medium>{props.title}</Label>
      </View>
      <Label size="sm" tone="muted">{props.sub}</Label>
    </BaseButton>
  );
}

/** The mark of a step: circle-check / spinner / circle-dashed / circle-alert / circle-x, coloured
 * (v5 §7). The accessible name is the state. */
function StepGlyph(props: { state: StepState; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.state} class="h-5 w-5 items-center justify-center">
      <If
        when={props.state === "running"}
        else={<Icon testID={props.testID ? `${props.testID}-${stepIcon(props.state)}` : undefined} name={stepIcon(props.state)} size={16} tone={STEP_TONE[props.state]} />}
      >
        <Spinner testID={props.testID ? `${props.testID}-spinner` : undefined} size={12} label="" />
      </If>
    </View>
  );
}

/** One check: glyph, title, detail; then its line, the fix box and any inline content. */
function StepRow(props: {
  step: Step;
  copied: boolean;
  onCopy: (cmd: string) => void;
  onRun?: (cmd: string) => void;
  logins: HarnessLogin[];
  skipped: string[];
  children?: import("nsh").JSX.Element;
}) {
  const s = () => props.step;
  const id = () => `firstrun-step-${s().id}`;
  return (
    <View testID={id()} class="flex-col gap-1.5 border-b border-hairline py-2">
      <View class="min-h-6 flex-row items-center gap-2">
        <StepGlyph testID={`${id()}-glyph`} state={s().state} />
        <Label tone={s().state === "pending" ? "muted" : "strong"} medium class="flex-1" truncate>{s().title}</Label>
        <Each of={props.logins} key={(l) => l.harness}>
          {(l) => (
            <View testID={`firstrun-login-${l().harness}`} class={`flex-row items-center gap-1 ${props.skipped.includes(l().harness) ? "opacity-50" : ""}`}>
              <HarnessIcon harness={l().harness} size={16} />
              <Label size="sm" tone={l().state === "ok" ? "green" : l().state === "unknown" ? "muted" : "amber"}>
                {`${l().harness} ${l().state === "ok" ? "signed in" : l().state === "unknown" ? "sign-in unknown" : l().state === "missing" ? "not installed" : "not logged in"}`}
              </Label>
            </View>
          )}
        </Each>
        <If when={s().detail}>
          <Label testID={`${id()}-detail`} size="sm" tone="muted" truncate>{s().detail!}</Label>
        </If>
      </View>
      <If when={s().line}>
        <Label testID={`${id()}-line`} size="sm" tone="muted" class="pl-7">{s().line!}</Label>
      </If>
      <If when={s().fix}>
        <View testID={`${id()}-fix`} class={`ml-7 min-h-9 flex-row items-center gap-2 bg-background px-3 py-1.5 ${V3_RADIUS.row}`}>
          <Mono testID={`${id()}-fix-cmd`} size="sm" tone="text" class="flex-1" truncate>
            {`$ ${s().fix}${s().fixNote ? `    ${s().fixNote}` : ""}`}
          </Mono>
          <ActionButton testID={`${id()}-copy`} label={props.copied ? "Copied" : "Copy"} icon={props.copied ? "check" : "copy"} kind="neutral" size="sm" onPress={() => props.onCopy(s().fix!)} />
          <If when={props.onRun}>
            <ActionButton testID={`${id()}-run`} label="Run in terminal" icon="square-terminal" kind="neutral" size="sm" onPress={() => props.onRun?.(s().fix!)} />
          </If>
        </View>
      </If>
      {props.children}
    </View>
  );
}

/** A project on the machine, picked inline: avatar, name, the folder that tells twins apart, path,
 * agent count, running / stopped (dot and word: never colour alone), ✓ when chosen. */
function ProjectRow(props: { store: Store; project: Project; where: string | null; active: boolean; onPress: () => void }) {
  const name = () => props.project.name;
  const count = () => props.store.projectAgentCount(name());
  const countText = () => {
    const n = count();
    return n === null ? "" : n === 0 ? "no agents" : n === 1 ? "1 agent" : `${n} agents`;
  };
  const running = () => props.project.running;
  return (
    <BaseButton
      testID={`firstrun-project-${name()}`}
      accessibilityLabel={`Choose ${name()}${props.where ? ` in ${props.where}` : ""}`}
      selected={props.active}
      onPress={props.onPress}
      class={`h-8 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} ${props.active ? "bg-raised" : "hover:bg-raised"}`}
    >
      <LetterAvatar name={name()} size={20} />
      <Label tone="strong" medium>{name()}</Label>
      <If when={props.where}>
        <Label testID={`firstrun-project-${name()}-where`} size="sm" tone="muted">{props.where!}</Label>
      </If>
      <Mono testID={`firstrun-project-${name()}-path`} size="sm" tone="subtext" class="flex-1" truncate>{shortPath(props.project.path)}</Mono>
      <Label testID={`firstrun-project-${name()}-count`} size="sm" tone="faint">{countText()}</Label>
      <View testID={`firstrun-project-${name()}-state`} accessibilityLabel={running() ? "running" : "stopped"} class="flex-row items-center gap-1">
        <View class={`h-[7px] w-[7px] rounded-full ${running() ? "bg-tone-green" : "bg-faint"}`} />
        <Label size="sm" tone={running() ? "green" : "faint"}>{running() ? "running" : "stopped"}</Label>
      </View>
      {/* The check mark's room is kept on every row, so choosing one shifts nothing (BB-28). */}
      <View class="w-[14px] items-center">
        <If when={props.active}>
          <View testID={`firstrun-project-${name()}-chosen`} accessibilityLabel="chosen">
            <Icon name="check" size={14} tone="blue" />
          </View>
        </If>
      </View>
    </BaseButton>
  );
}

/** New project… (v6 F9): a folder name, then `jonggrang projects new` + `jonggrang up` to copy or
 * run in a terminal on the machine (the store has no project_new call yet). */
function NewProject(props: {
  open: boolean;
  name: string;
  check: { name: string | null; error: string | null };
  copied: string | null;
  onOpen: () => void;
  onClose: () => void;
  onName: (v: string) => void;
  onCopy: (cmd: string) => void;
  onRun?: (cmd: string) => void;
}) {
  const cmd = () => (props.check.name ? newProjectCommand(props.check.name) : null);
  return (
    <If
      when={props.open}
      else={
        <BaseButton
          testID="firstrun-project-new"
          accessibilityLabel="New project…"
          onPress={props.onOpen}
          class={`h-7 flex-row items-center gap-2 px-2 ${V3_RADIUS.row} hover:bg-raised`}
        >
          <Icon name="plus" size={12} tone="blue" />
          <Label size="sm" tone="blue">New project…</Label>
        </BaseButton>
      }
    >
      <View testID="firstrun-new" class={`mt-1 flex-col gap-1.5 bg-background p-2 ${V3_RADIUS.row}`}>
        <View class="flex-row items-center gap-2">
          <Label size="sm" tone="muted">Folder name</Label>
          <Input
            testID="firstrun-new-name"
            value={props.name}
            placeholder="my-app"
            accessibilityLabel="New project folder name"
            onChange={(e) => props.onName(e.value)}
            class={`h-7 flex-1 bg-surface px-2 font-sans text-[13px] text-foreground ${V3_RADIUS.row}`}
          />
          <ActionButton testID="firstrun-new-cancel" label="Cancel" kind="ghost" size="sm" onPress={props.onClose} />
        </View>
        <If when={props.check.error}>
          <Label testID="firstrun-new-error" size="sm" tone="red">{props.check.error!}</Label>
        </If>
        <If when={cmd()}>
          <View class="flex-row items-center gap-2">
            <Mono testID="firstrun-new-cmd" size="sm" tone="text" class="flex-1" truncate>{`$ ${cmd()}`}</Mono>
            <ActionButton
              testID="firstrun-new-copy"
              label={props.copied === cmd() ? "Copied" : "Copy"}
              icon={props.copied === cmd() ? "check" : "copy"}
              kind="neutral"
              size="sm"
              onPress={() => props.onCopy(cmd()!)}
            />
            <If when={props.onRun}>
              <ActionButton testID="firstrun-new-run" label="Run in terminal" icon="square-terminal" kind="neutral" size="sm" onPress={() => props.onRun?.(cmd()!)} />
            </If>
          </View>
          <Label size="sm" tone="faint">Creates the folder in the machine's projects folder with git init and starts its team. Re-check lists it.</Label>
        </If>
      </View>
    </If>
  );
}

/** A saved machine under the card: name, transport and projects, online/offline dot, last used. */
function RecentRow(props: { store: Store; machine: Machine; projects: string[]; onPress: () => void }) {
  const m = () => props.machine;
  const status = () => machineConn(props.store.conn(), m().name);
  const online = () => status() === "online";
  const projects = () => (props.store.conn().machine === m().name && props.store.online() ? [...new Set(props.store.projects().map((p) => p.name))] : props.projects);
  const meta = () =>
    [transportTag(m()).toLowerCase() === "tunnel" ? "iroh" : machineKind(m()), machineTarget(m()), projects().length > 0 ? projects().slice(0, 3).join(", ") : null].filter(Boolean).join(" · ");
  const used = () => lastUsed(m().added);
  return (
    <BaseButton
      testID={`firstrun-recent-${machineSlug(m().name)}`}
      accessibilityLabel={`Connect ${m().name}`}
      onPress={props.onPress}
      class={`h-10 flex-row items-center gap-3 bg-surface px-3 hover:bg-raised ${V3_RADIUS.row}`}
    >
      <ServerIcon />
      <Label tone="strong" medium>{m().name}</Label>
      <Label size="sm" tone="faint" class="flex-1" truncate>{meta()}</Label>
      <View class={`h-[7px] w-[7px] rounded-full ${online() ? "bg-tone-green" : status() === "connecting" ? "bg-tone-blue" : "bg-faint"}`} />
      <Label testID={`firstrun-recent-${machineSlug(m().name)}-state`} size="sm" tone="muted">{status()}</Label>
      <If when={used()}>
        <Label size="sm" tone="faint">{`added ${used()}`}</Label>
      </If>
      <Icon name="chevron" tone="faint" size={14} />
    </BaseButton>
  );
}

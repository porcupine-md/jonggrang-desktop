// Machines (§6.5 mobile tab root, desktop view, and the route when nothing is
// connected): saved machines with their state, a project picker for the
// connected one, pairing and forget.
import { Scroll, signal, View } from "nsh";
import type { Machine, Store } from "../../store";
import { Badge, Button, CONNECTION_STATUS, Mono, TONE_TEXT } from "../../ui";
import type { ScreenProps, ShellApi } from "../types";
import { connLine, day, machineConn, modePill } from "./model";
import { Pairing } from "./Pairing";

export function MachinesScreen(props: ScreenProps) {
  const store = props.store;
  const pairing = signal(false);
  const touch = () => props.shell.layout() === "mobile";
  const showPairing = () => pairing() || store.machines().length === 0;

  return (
    <View testID="screen-machines" class="flex-1 bg-background">
      <View class="h-11 flex-row items-center justify-between border-b border-border px-4">
        <Mono bold size="base">Machines</Mono>
        <If when={store.machines().length > 0 && !pairing()}>
          <Button testID="machines-pair" label="＋ Pair machine" variant="outline" size={touch() ? "lg" : "sm"} onPress={() => pairing.set(true)} />
        </If>
      </View>
      <Scroll class="flex-1">
        <View class="gap-4 p-4">
          <If when={showPairing()}>
            <Pairing
              store={store}
              touch={touch()}
              onPaired={() => pairing.set(false)}
              onCancel={store.machines().length > 0 ? () => pairing.set(false) : undefined}
            />
          </If>
          <If when={store.machines().length > 0}>
            <View class="gap-1">
              <Mono size="xs" tone="subtext" bold>PAIRED MACHINES</Mono>
              <Each of={store.machines()} key={(m) => m.name}>
                {(m) => <MachineRow store={store} shell={props.shell} machine={m()} touch={touch()} />}
              </Each>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

/** A row per saved machine: glyph, name, mode, state; Connect / Open, Forget…; projects once online. */
function MachineRow(props: { store: Store; shell: ShellApi; machine: Machine; touch: boolean }) {
  const store = props.store;
  const confirm = signal(false);
  const busy = signal(false);
  const error = signal<string | null>(null);
  const name = () => props.machine.name;
  const state = () => CONNECTION_STATUS[machineConn(store.conn(), name())];
  const here = () => store.conn().machine === name();
  const online = () => here() && store.online();
  const pill = () => modePill(here() ? (store.mode() ?? props.machine.mode) : props.machine.mode);
  const size = () => (props.touch ? "lg" : "sm");

  const connect = () => {
    error.set(null);
    store.connect(name()).catch((e) => error.set(e instanceof Error ? e.message : String(e)));
  };
  const forget = async () => {
    busy.set(true);
    try {
      await store.forget(name());
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    } finally {
      busy.set(false);
      confirm.set(false);
      // The list is the truth even when forget reported an error after removing it.
      void store.refreshMachines();
    }
  };
  const openProject = (project: string) => {
    void store.setProject(project).catch(() => {});
    props.shell.open({ kind: "project", name: project, machine: name() });
  };

  return (
    <View testID={`machine-${name()}`} class="gap-2 rounded-md border border-border bg-card p-3">
      <View class="flex-row items-center gap-2">
        <Mono size="base" class={TONE_TEXT[state().tone]} testID={`machine-${name()}-glyph`}>{state().glyph}</Mono>
        <View class="flex-1 gap-0.5">
          <View class="flex-row items-center gap-2">
            <Mono bold>{name()}</Mono>
            <If when={pill()}>
              <Badge label={pill()!.label} tone={pill()!.tone} />
            </If>
          </View>
          <Mono testID={`machine-${name()}-state`} size="xs" tone="muted" truncate>
            {[connLine(store.conn(), name()), props.machine.expires ? `expires ${day(props.machine.expires)}` : null].filter(Boolean).join(" · ")}
          </Mono>
        </View>
        <If when={!confirm()}>
          <If
            when={online()}
            else={<Button testID={`machine-${name()}-connect`} label={here() ? "Reconnect" : "Connect"} variant="primary" size={size()} onPress={() => (here() ? store.reconnect() : connect())} />}
          >
            <Button testID={`machine-${name()}-open`} label="Open" variant="outline" size={size()} onPress={() => props.shell.open({ kind: "machine", name: name() })} />
          </If>
          <Button testID={`machine-${name()}-forget`} label="Forget…" variant="ghost" size={size()} onPress={() => confirm.set(true)} />
        </If>
      </View>

      <If when={confirm()}>
        <View testID={`machine-${name()}-confirm`} class="flex-row flex-wrap items-center gap-2">
          <Mono size="xs" tone="warn" class="flex-1">{`Forget ${name()}? You will have to pair it again.`}</Mono>
          <Button testID={`machine-${name()}-forget-yes`} label="Forget" variant="destructive" size={size()} busy={busy()} onPress={() => void forget()} />
          <Button testID={`machine-${name()}-forget-no`} label="Cancel" variant="ghost" size={size()} onPress={() => confirm.set(false)} />
        </View>
      </If>

      <If when={online()}>
        <View testID={`machine-${name()}-projects`} class="gap-1 border-t border-border pt-2">
          <Mono size="xs" tone="subtext" bold>PROJECTS</Mono>
          <If when={store.projects().length === 0}>
            <Mono size="xs" tone="muted">No projects on this machine yet.</Mono>
          </If>
          <Each of={store.projects()} key={(p) => p.name}>
            {(p) => (
              <View
                testID={`project-${p().name}`}
                role="button"
                accessibilityLabel={`Open ${p().name}`}
                onPress={() => openProject(p().name)}
                class={`flex-row items-center gap-2 rounded-sm px-2 hover:bg-accent ${props.touch ? "h-11" : "h-7"}`}
              >
                <Mono tone={p().running ? "ok" : "muted"}>{p().running ? "●" : "○"}</Mono>
                <Mono bold={p().running}>{p().name}</Mono>
                <Mono size="xs" tone="muted" class="flex-1" truncate>{p().path}</Mono>
                <Mono size="xs" tone={p().running ? "ok" : "muted"}>{p().running ? "team running" : "stopped"}</Mono>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={error()}>
        <Mono testID={`machine-${name()}-error`} size="xs" tone="error">{`✖ ${error()}`}</Mono>
      </If>
    </View>
  );
}

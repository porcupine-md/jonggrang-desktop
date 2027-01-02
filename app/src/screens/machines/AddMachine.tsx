// Add a machine: Pair (a jonggrang://pair link or ticket + code), SSH (like
// `jonggrang attach --remote user@host`) or LAN (a lite address). SSH is
// desktop only: the core says `unsupported` on iOS/Android (store.stdioSupported)
// and the choice is hidden there. The SSH form saves the machine, connects and
// follows the connection until it is online or fails with a [code] the bridge
// classified (ui/errors.ts stdioError).
import { computed, effect, signal, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Input } from "nsh/base";
import type { Machine, SavedSshMachine, Store } from "../../store";
import { ActionButton, InsetCard, Label, StatusIndicator, TabChip, V3_RADIUS, errorText, stdioError } from "../../ui";
import { validSshTarget } from "./model";
import { Pairing } from "./Pairing";
import { StdioProblem } from "./parts";

export type AddChoice = "pair" | "ssh" | "lan";

const INPUT = "h-9 rounded-[6px] bg-raised px-3 font-mono text-[13px] leading-[18px] text-foreground focus:ring-1 focus:ring-tone-blue";
const NAME_INPUT = "h-9 rounded-[6px] bg-raised px-3 font-sans text-[13px] leading-[18px] text-foreground focus:ring-1 focus:ring-tone-blue";

export interface AddMachineProps {
  store: Store;
  touch?: boolean;
  /** The choice shown first (default Pair). */
  initial?: AddChoice;
  /** A machine was added (and, for SSH, connected). */
  onDone?: (m: Machine) => void;
  /** Hidden when there is nothing to go back to (no machines yet). */
  onCancel?: () => void;
}

export function AddMachine(props: AddMachineProps) {
  const store = props.store;
  const choice = signal<AddChoice>(props.initial ?? "pair");
  // Mobile builds cannot reach a host over ssh yet: hide the choice once the core says so.
  const ssh = () => store.stdioSupported() !== false;
  const choices = (): { id: AddChoice; label: string }[] => [
    { id: "pair", label: "Pair" },
    ...(ssh() ? [{ id: "ssh" as const, label: "SSH" }] : []),
    { id: "lan", label: "LAN" },
  ];
  effect(() => {
    if (!ssh() && choice() === "ssh") choice.set("pair");
  });

  return (
    <View testID="add-machine" class="flex-col gap-2">
      <View class="flex-row items-center gap-2">
        <Label size="sm" tone="muted" medium>Add machine</Label>
        <View testID="add-method" class="flex-1 flex-row flex-wrap items-center gap-1">
          <Each of={choices()} key={(c) => c.id}>
            {(c) => <TabChip testID={`add-method-${c().id}`} label={c().label} active={choice() === c().id} onPress={() => choice.set(c().id)} />}
          </Each>
        </View>
      </View>
      <If when={choice() === "pair"}>
        <Pairing store={store} touch={props.touch} onPaired={(m) => props.onDone?.(m)} onCancel={props.onCancel} />
      </If>
      <If when={choice() === "lan"}>
        <Pairing store={store} touch={props.touch} initialMethod="lite" title="Pair over LAN" onPaired={(m) => props.onDone?.(m)} onCancel={props.onCancel} />
      </If>
      <If when={choice() === "ssh"}>
        <SshSetup store={store} touch={props.touch} onDone={props.onDone} onCancel={props.onCancel} />
      </If>
    </View>
  );
}

function Field(props: { label: string; children: import("nsh").JSX.Element }) {
  return (
    <View class="gap-1.5">
      <Label size="sm" tone="muted">{props.label}</Label>
      {props.children}
    </View>
  );
}

/** The SSH form: `user@host` or an alias, an optional label (and remote session, once the core can scope one). */
export function SshSetup(props: { store: Store; touch?: boolean; onDone?: (m: Machine) => void; onCancel?: () => void }) {
  const store = props.store;
  const target = signal("");
  const label = signal("");
  const session = signal("");
  const busy = signal(false);
  const error = signal<string | null>(null);
  /** The machine being connected (its saved name), while the form follows it. */
  const added = signal<Machine | null>(null);
  const size = () => (props.touch ? "lg" : "md") as "lg" | "md";
  const sessions = () => store.canSetSession();

  void store.loadSshSuggestions();

  const ready = () => validSshTarget(target()) && !busy();
  const host = () => target().trim();

  /** The connection of the added machine, while the form follows it. */
  const conn = computed(() => {
    const m = added();
    const c = store.conn();
    return m && c.machine === m.name ? c : null;
  });
  const online = () => conn()?.state === "online";
  const connecting = () => conn()?.state === "connecting" || conn()?.state === "idle";
  const failed = () => conn() !== null && !online() && !connecting();
  const problem = () => (failed() && conn()?.reason ? stdioError(conn()!.reason!, host()) : null);
  const failText = () => (failed() && !problem() ? errorText(conn()?.reason ?? conn()?.state ?? "") : null);
  const attempt = () => conn()?.attempt ?? 1;

  effect(() => {
    const m = added();
    if (m && online()) {
      // Not inside the effect's run: closing the form writes other signals.
      queueMicrotask(() => {
        if (added() !== m) return;
        added.set(null);
        props.onDone?.(m);
      });
    }
  });

  const pick = (s: SavedSshMachine) => {
    target.set(s.target);
    if (s.label && !label()) label.set(s.label);
    if (s.session && sessions() && !session()) session.set(s.session);
    error.set(null);
  };

  const connect = async () => {
    if (!ready()) return;
    busy.set(true);
    error.set(null);
    added.set(null);
    try {
      const m = await store.addSshMachine(host(), label(), sessions() ? session() : undefined);
      added.set(m);
      await store.connect(m.name);
    } catch (e) {
      error.set(errorText(e));
    } finally {
      busy.set(false);
    }
  };

  return (
    <InsetCard testID="ssh-setup" padded class="gap-3 p-4">
      <View class="flex-row items-center justify-between">
        <Label size="lg" tone="strong">Connect over SSH</Label>
        <If when={props.onCancel}>
          <ActionButton testID="ssh-cancel" label="Cancel" kind="ghost" size="sm" onPress={() => props.onCancel?.()} />
        </If>
      </View>
      <Label testID="ssh-note" size="sm" tone="muted">
        Uses your ~/.ssh keys and config (no password prompts). jonggrang must be installed on the host.
      </Label>
      <Field label="Host">
        <Input
          testID="ssh-target"
          class={INPUT}
          placeholder="user@host or ssh alias"
          value={target()}
          autoCapitalize="none"
          autoCorrect={false}
          onChange={(e) => {
            target.set(e.value);
            error.set(null);
          }}
          onSubmit={() => void connect()}
        />
      </Field>
      <If when={store.sshSuggestions().length > 0}>
        <View testID="ssh-suggestions" class="flex-row flex-wrap items-center gap-1.5">
          <Label size="sm" tone="faint">Saved in jonggrang:</Label>
          <Each of={store.sshSuggestions()} key={(s) => s.id}>
            {(s) => (
              <BaseButton
                testID={`ssh-suggestion-${s().id}`}
                accessibilityLabel={`Use ${s().target}`}
                onPress={() => pick(s())}
                class={`${props.touch ? "h-9" : "h-7"} flex-row items-center gap-1.5 bg-raised px-2 hover:bg-surface ${V3_RADIUS.row}`}
              >
                <If when={s().label}>
                  <Label size="sm" tone="strong" medium>{s().label!}</Label>
                </If>
                <Label size="sm" tone="muted">{s().target}</Label>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
      <Field label="Label (optional)">
        <Input testID="ssh-label" class={NAME_INPUT} placeholder="build box" value={label()} autoCorrect={false} onChange={(e) => label.set(e.value)} />
      </Field>
      <If when={sessions()}>
        <Field label="Remote session (optional)">
          <Input testID="ssh-session" class={INPUT} placeholder="default" value={session()} autoCapitalize="none" autoCorrect={false} onChange={(e) => session.set(e.value)} />
        </Field>
      </If>
      <View class="flex-row items-center gap-2">
        <ActionButton testID="ssh-connect" label="Connect" kind="primary" size={size()} disabled={!ready()} busy={busy() || connecting()} onPress={() => void connect()} />
        <If when={target().trim() !== "" && !validSshTarget(target())}>
          <Label testID="ssh-invalid" size="sm" tone="amber">Use user@host, host:port or an ssh alias (no spaces).</Label>
        </If>
      </View>
      <If when={connecting()}>
        <View testID="ssh-progress" class="flex-row items-center gap-2">
          <StatusIndicator status="working" />
          <Label size="sm" tone="muted">{`Connecting to ${host()} over ssh…${attempt() > 1 ? ` (attempt ${attempt()})` : ""}`}</Label>
        </View>
      </If>
      <If when={failed()}>
        <View testID="ssh-failed" class="flex-col gap-1">
          <If when={problem()} else={<Label testID="ssh-failed-text" size="sm" tone="red">{failText() ?? ""}</Label>}>
            {(p) => (
              <StdioProblem
                testID="ssh-problem"
                problem={p()}
                host={host()}
                onInstall={store.canMachineInstall() ? () => store.machineInstall(host()) : undefined}
                onInstalled={() => {
                  const m = added();
                  if (m) void store.connect(m.name).catch((e) => error.set(errorText(e)));
                }}
              />
            )}
          </If>
          <Label size="sm" tone="faint">The machine is saved: fix it, then press Connect again, or forget it from the list.</Label>
        </View>
      </If>
      <If when={error()}>
        <Label testID="ssh-error" size="sm" tone="red">{error()!}</Label>
      </If>
    </InsetCard>
  );
}

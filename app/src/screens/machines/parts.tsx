// v3 pieces shared by the machines home and the machine/project pages: the
// drawn server icon, the 56pt agent row of an inset card, a plain section label
// and label/value rows. Built on src/ui Kit (Label, StatusIndicator …).
import type { JSX } from "nsh";
import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { ActionButton, HarnessIcon, Icon, INSTALL_COMMAND, Label, Mono, Pill, StatusIndicator, V3_RADIUS, type StdioError } from "../../ui";
import type { MachineInstall } from "../../store";
import { installDoneText, installErrorText } from "./model";
import { activityLine, type AgentLine } from "./rows";

/** A drawn server (two stacked bars), muted; no font glyph. */
export function ServerIcon() {
  return (
    <View class="h-4 w-4 flex-col justify-center gap-[2px]">
      <View class="h-[6px] rounded-[2px] border-[1.5px] border-muted-foreground" />
      <View class="h-[6px] rounded-[2px] border-[1.5px] border-muted-foreground" />
    </View>
  );
}

/** Three drawn dots (a "more" button). */
export function MoreDots() {
  return (
    <View class="flex-row items-center gap-[3px]">
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
      <View class="h-[4px] w-[4px] rounded-full bg-muted-foreground" />
    </View>
  );
}

/** A 28pt round icon button with an accessible name. */
export function IconButton(props: { label: string; testID?: string; onPress?: () => void; children?: JSX.Element }) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="h-7 w-7 items-center justify-center rounded-full hover:bg-raised"
    >
      {props.children}
    </BaseButton>
  );
}

/** An agent row (56pt): harness tile, bold name + task, activity · age, status, ›. Idle = dimmed. */
export function AgentLineRow(props: { line: AgentLine; last?: boolean; touch?: boolean; testID?: string; onPress?: () => void }) {
  const l = () => props.line;
  const idle = () => l().status === "idle";
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={`Open ${l().name}`}
      onPress={props.onPress}
      class={`${props.touch ? "min-h-14" : "min-h-12"} flex-row items-center gap-3 px-3 py-2 hover:bg-raised ${props.last ? "" : "border-b border-hairline"} ${idle() ? "opacity-60" : ""}`}
    >
      <HarnessIcon harness={l().harness} name={l().name} size={28} />
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-1.5">
          <Label tone="strong" class="font-semibold" truncate>{l().name}</Label>
          <If when={l().task}>
            <Label class="flex-1" tone="text" truncate>{l().task}</Label>
          </If>
        </View>
        {/* Activity · age: the age is its own label so a long activity truncates before it, never the age. */}
        <If when={activityLine(l())}>
          <View testID={props.testID ? `${props.testID}-activity` : undefined} class="flex-row items-center">
            <If when={l().activity}>
              <Label class="shrink" size="sm" tone="muted" truncate>{l().activity}</Label>
            </If>
            <If when={l().age}>
              <Label testID={props.testID ? `${props.testID}-age` : undefined} class={`shrink-0 ${l().activity ? "ml-1" : ""}`} size="sm" tone="muted">
                {l().activity ? `· ${l().age}` : l().age}
              </Label>
            </If>
          </View>
        </If>
      </View>
      <StatusIndicator testID={props.testID ? `${props.testID}-status` : undefined} status={l().status} showIdle={false} />
      <Icon name="chevron" tone="faint" size={14} />
    </BaseButton>
  );
}

/** A small grey section label in sentence case with an optional count ("Needs you 2") and right-side control. */
export function SectionLabel(props: { title: string; count?: number; trailing?: JSX.Element; testID?: string; children?: JSX.Element }) {
  return (
    <View testID={props.testID} class="flex-col gap-1">
      <View class="h-7 flex-row items-center gap-1.5">
        <Label testID={props.testID ? `${props.testID}-label` : undefined} size="sm" tone="muted" medium>{props.title}</Label>
        <If when={props.count !== undefined}>
          <Label testID={props.testID ? `${props.testID}-count` : undefined} size="sm" tone="faint">{String(props.count)}</Label>
        </If>
        <View class="flex-1" />
        {props.trailing}
      </View>
      {props.children}
    </View>
  );
}

/** A label/value row (host info, pairing). */
export function InfoRow(props: { label: string; value: string; mono?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class="min-h-7 flex-row items-center gap-3">
      <Label size="sm" tone="muted" class="w-24">{props.label}</Label>
      <Text class={`flex-1 line-clamp-1 text-foreground ${props.mono ? "font-mono text-[12px] leading-[16px]" : "font-sans text-[13px] leading-[18px]"}`}>{props.value}</Text>
    </View>
  );
}

/** A text link (Board / Files / Memory on the project page). */
export function TextLink(props: { label: string; testID?: string; onPress?: () => void }) {
  return (
    <BaseButton testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} class={`h-7 flex-row items-center px-1.5 ${V3_RADIUS.row} hover:bg-raised`}>
      <Label tone="blue" medium>{props.label}</Label>
    </BaseButton>
  );
}

/** The small transport tag of a machine ("SSH", "Local", "Tunnel", "LAN"). */
export function TransportTag(props: { label: string; testID?: string }) {
  return <Pill testID={props.testID} label={props.label} />;
}

/**
 * An ssh / local connection failure: what went wrong, what to do, and for a
 * missing or old jonggrang the install command to run on the host (there is no
 * remote install action). The ssh stderr tail is kept, faint, for details.
 */
/** A failed stdio connection: title, hint and, for a missing jonggrang, how to install it. With
 * `onInstall` (an ssh host, a core with `jonggrang machine install`, 0.53) it offers "Install
 * jonggrang on <host>" and calls `onInstalled` after a successful run (to connect again); the
 * command to run there stays below as the fallback. */
export function StdioProblem(props: {
  problem: StdioError;
  host: string;
  testID?: string;
  onInstall?: () => Promise<MachineInstall>;
  onInstalled?: () => void;
}) {
  const p = () => props.problem;
  const id = (s: string) => (props.testID ? `${props.testID}-${s}` : undefined);
  const busy = signal(false);
  const done = signal<string | null>(null);
  const failed = signal<string | null>(null);
  const install = async () => {
    if (!props.onInstall || busy()) return;
    busy.set(true);
    done.set(null);
    failed.set(null);
    try {
      const r = await props.onInstall();
      done.set(installDoneText(r, props.host));
      props.onInstalled?.();
    } catch (e) {
      failed.set(installErrorText(e));
    } finally {
      busy.set(false);
    }
  };
  return (
    <View testID={props.testID} class="flex-col gap-1.5">
      <Label testID={props.testID ? `${props.testID}-title` : undefined} size="sm" tone={p().code === "exited" || p().code === "unreachable" ? "amber" : "red"} medium>{p().title}</Label>
      <Label testID={props.testID ? `${props.testID}-hint` : undefined} size="sm" tone="muted">{p().hint}</Label>
      <If when={p().install}>
        <View testID={props.testID ? `${props.testID}-install` : undefined} class="flex-col gap-1">
          <If when={props.onInstall}>
            <View class="flex-row items-center gap-2">
              <ActionButton testID={id("install-run")} label={`Install jonggrang on ${props.host}`} kind="primary" size="sm" busy={busy()} onPress={() => void install()} />
            </View>
            <If when={done()}>
              <Label testID={id("install-done")} size="sm" tone="green">{done()!}</Label>
            </If>
            <If when={failed()}>
              <Label testID={id("install-error")} size="sm" tone="red">{failed()!}</Label>
            </If>
          </If>
          <Label size="sm" tone="muted">{props.onInstall ? "Or run this in a terminal there:" : `Install jonggrang on ${props.host} (in a terminal there):`}</Label>
          <View class={`bg-raised px-2 py-1.5 ${V3_RADIUS.row}`}>
            <Mono size="xs" tone="text">{INSTALL_COMMAND}</Mono>
          </View>
          <Label size="sm" tone="faint">Then connect again.</Label>
        </View>
      </If>
      <If when={p().stderr}>
        <Mono testID={props.testID ? `${props.testID}-stderr` : undefined} size="2xs" tone="subtext" truncate>{p().stderr!}</Mono>
      </If>
    </View>
  );
}

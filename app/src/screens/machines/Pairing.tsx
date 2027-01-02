// Pair a machine (§5.7 Pair Machine…, §6.6): a jonggrang://pair link, a jgt1
// ticket + code, or a lite address + host id + code. NSH has no camera / QR
// scanner widget, so mobile pastes the link too (bridge/API_GAPS.txt).
import { signal, View } from "nsh";
import { Input, OtpInput } from "nsh/base";
import type { Machine, PairHandle, PairOffer, PairRequest, PairStep, Store } from "../../store";
import { ActionButton, InsetCard, Label, Pill, StatusIndicator, TabChip, type V3Status, errorText } from "../../ui";
import { cleanCode, day, isPairUri, pairedLine } from "./model";

export type PairMethod = "link" | "ticket" | "lite";
type Method = PairMethod;

/** v3 field: raised fill, radius 6, no border; mono because links, tickets and codes are code. */
const INPUT = "h-9 rounded-[6px] bg-raised px-3 font-mono text-[13px] leading-[18px] text-foreground focus:ring-1 focus:ring-tone-blue";
const NAME_INPUT = "h-9 rounded-[6px] bg-raised px-3 font-sans text-[13px] leading-[18px] text-foreground focus:ring-1 focus:ring-tone-blue";

/** A pairing step as a v3 status mark, a text tone and a line (the progress row). */
function stepLine(s: PairStep): { status: V3Status | null; tone: "muted" | "red" | "amber" | "blue"; text: string } {
  switch (s.step) {
    case "connecting":
      return { status: "working", tone: "muted", text: "Connecting to the host…" };
    case "waiting_for_approval":
      return { status: "working", tone: "muted", text: "Waiting for approval on the host…" };
    case "approved":
      return { status: "done", tone: "blue", text: "Approved" };
    case "denied":
      return { status: null, tone: "red", text: `Declined on the host${s.reason ? `: ${s.reason}` : ""}` };
    case "expired":
      return { status: null, tone: "amber", text: `Code expired${s.reason ? `: ${s.reason}` : ""}` };
  }
}
const CODE_LEN = 8;

/** Shown under the link field when it holds text that is not a pairing link. */
export const NOT_A_LINK_HINT = "Paste the jonggrang://pair link from jonggrang tunnel pair";

/**
 * A pairing error in words a person can act on, plus the raw SDK text as `detail`
 * (null when the friendly line already is the raw text). The SDK's own wording
 * ("bad ticket encoding: non-zero trailing bits at 6") says what broke, not what to do.
 */
export function friendlyPairError(raw: string): { text: string; detail: string | null } {
  const r = raw.toLowerCase();
  const damaged = "This pairing link is damaged or incomplete. Copy it again.";
  let text: string | null = null;
  if (/newer than this client understands/.test(r)) text = "This pairing link is from a newer jonggrang. Update this app, then try again.";
  else if (/bad ticket|ticket contents|pairing uri (without|with a bad)|not a jonggrang pairing uri/.test(r)) text = damaged;
  if (!text) return { text: raw, detail: null };
  return { text, detail: raw };
}
const METHODS: { id: Method; label: string }[] = [
  { id: "link", label: "Link" },
  { id: "ticket", label: "Ticket + code" },
  { id: "lite", label: "Lite address" },
];

export interface PairingProps {
  store: Store;
  /** Mobile: touch sizes and the "printed by jonggrang tunnel pair" hint. */
  touch?: boolean;
  /** Called with the new machine after a successful pairing. */
  onPaired?: (m: Machine) => void;
  onCancel?: () => void;
  /** The method shown first (default the link; "lite" for Add machine › LAN). */
  initialMethod?: PairMethod;
  /** The card's title (default "Pair a machine"). */
  title?: string;
}

function Field(props: { label: string; children: import("nsh").JSX.Element }) {
  return (
    <View class="gap-1.5">
      <Label size="sm" tone="muted">{props.label}</Label>
      {props.children}
    </View>
  );
}

export function Pairing(props: PairingProps) {
  const method = signal<Method>(props.initialMethod ?? "link");
  const link = signal("");
  const ticket = signal("");
  const addr = signal("");
  const hostId = signal("");
  const code = signal("");
  const name = signal("");
  const busy = signal(false);
  /** The raw error text; shown through friendlyPairError. */
  const error = signal<string | null>(null);
  const result = signal<Machine | null>(null);
  const offer = signal<PairOffer | null>(null);
  /** The latest step of the pairing in progress (or of the last one, when it ended declined/expired). */
  const step = signal<PairStep | null>(null);
  const cancelled = signal(false);
  let handle: PairHandle | null = null;
  /** Bumped per attempt so steps of an abandoned pairing are ignored. */
  let attempt = 0;

  const inspect = async (text: string) => {
    link.set(text);
    offer.set(null);
    error.set(null);
    if (!isPairUri(text)) return;
    try {
      offer.set(await props.store.inspectUri(text.trim()));
    } catch (e) {
      error.set(errorText(e));
    }
  };

  const ready = () => {
    switch (method()) {
      case "link":
        return isPairUri(link()) && !offer()?.expired;
      case "ticket":
        return ticket().trim().startsWith("jgt1") && cleanCode(code()).length === CODE_LEN;
      case "lite":
        return addr().trim() !== "" && hostId().trim() !== "" && cleanCode(code()).length === CODE_LEN;
    }
  };

  const request = (): PairRequest => {
    const n = name().trim() || undefined;
    switch (method()) {
      case "link":
        return { uri: link().trim(), name: n };
      case "ticket":
        return { ticket: ticket().trim(), code: cleanCode(code()), name: n };
      case "lite":
        return { addr: addr().trim(), host_id: hostId().trim(), code: cleanCode(code()), name: n };
    }
  };

  const pair = async () => {
    if (!ready() || busy()) return;
    busy.set(true);
    error.set(null);
    result.set(null);
    step.set(null);
    cancelled.set(false);
    const mine = ++attempt;
    // The first step may arrive synchronously, before the handle is returned.
    const h = props.store.pairWithProgress(request(), (s) => {
      if (attempt === mine) step.set(s);
    });
    handle = h;
    try {
      const m = await h.done;
      result.set(m);
      code.set("");
      step.set(null);
      props.onPaired?.(m);
    } catch (e) {
      const msg = errorText(e);
      if (cancelled()) step.set(null);
      // A declined or expired step already says why; anything else is an error line.
      else if (step()?.step !== "denied" && step()?.step !== "expired") error.set(msg);
    } finally {
      if (handle === h) handle = null;
      busy.set(false);
    }
  };

  /** Gives up the pairing in progress (the host's request lapses). */
  const cancelPairing = () => {
    if (!handle) return;
    cancelled.set(true);
    handle.cancel();
  };

  const stepView = () => {
    const s = step();
    return s && (busy() || s.step === "denied" || s.step === "expired") ? stepLine(s) : null;
  };

  const size = () => (props.touch ? "lg" : "md") as "lg" | "md";

  return (
    <InsetCard testID="pairing" padded class="gap-3 p-4">
      <View class="flex-row items-center justify-between">
        <Label size="lg" tone="strong">{props.title ?? "Pair a machine"}</Label>
        <If when={props.onCancel}>
          <ActionButton testID="pair-cancel" label="Cancel" kind="ghost" size="sm" onPress={() => {
            cancelPairing();
            props.onCancel?.();
          }} />
        </If>
      </View>
      <Label size="sm" tone="muted">
        {props.touch
          ? "On the host run jonggrang tunnel pair, then paste the jonggrang://pair link it prints (or its ticket and code)."
          : "On the host run jonggrang tunnel pair and paste the jonggrang://pair link, or the jgt1… ticket and its code."}
      </Label>
      <View testID="pair-method" class="flex-row flex-wrap items-center gap-1">
        <Each of={METHODS} key={(m) => m.id}>
          {(m) => (
            <TabChip
              testID={`pair-method-${m().id}`}
              label={m().label}
              active={method() === m().id}
              onPress={() => {
                method.set(m().id);
                error.set(null);
              }}
            />
          )}
        </Each>
      </View>

      <If when={method() === "link"}>
        <Field label="Pairing link">
          <Input
            testID="pair-link"
            class={INPUT}
            placeholder="jonggrang://pair?…"
            value={link()}
            autoCapitalize="none"
            autoCorrect={false}
            onChange={(e) => void inspect(e.value)}
            onSubmit={() => void pair()}
          />
        </Field>
        <If when={link().trim() !== "" && !isPairUri(link())}>
          <Label testID="pair-link-hint" size="sm" tone="amber">{NOT_A_LINK_HINT}</Label>
        </If>
        <If when={offer()}>
          {(o) => (
            <View testID="pair-offer" class="flex-row flex-wrap items-center gap-2">
              <Label size="sm" tone="text">{`${o().name ?? "host"} · ${o().host_id.slice(0, 12)} · ${o().transport}`}</Label>
              <If when={o().mode}>
                <Pill label={o().mode!} tone="blue" />
              </If>
              <If when={o().expired} else={<Label size="sm" tone="muted">{o().expires ? `code valid until ${day(o().expires)}` : ""}</Label>}>
                <Pill testID="pair-expired" label="code expired" tone="red" />
              </If>
            </View>
          )}
        </If>
      </If>

      <If when={method() === "ticket"}>
        <Field label="Ticket">
          <Input testID="pair-ticket" class={INPUT} placeholder="jgt1…" value={ticket()} autoCapitalize="none" autoCorrect={false} onChange={(e) => ticket.set(e.value)} />
        </Field>
      </If>

      <If when={method() === "lite"}>
        <Field label="Address">
          <Input testID="pair-addr" class={INPUT} placeholder="host:port" value={addr()} autoCapitalize="none" autoCorrect={false} onChange={(e) => addr.set(e.value)} />
        </Field>
        <Field label="Host id">
          <Input testID="pair-host-id" class={INPUT} placeholder="b7f3c2a1d4e5…" value={hostId()} autoCapitalize="none" autoCorrect={false} onChange={(e) => hostId.set(e.value)} />
        </Field>
      </If>

      <If when={method() !== "link"}>
        <Field label="Code (valid 10 minutes, one use)">
          <OtpInput
            testID="pair-code"
            length={CODE_LEN}
            groups={2}
            validationType="alphanumeric"
            value={code()}
            onChange={(e) => code.set(e.value)}
            accessibilityLabel="Pairing code, 8 characters"
            groupClass="flex-row gap-1"
            cellClass={`${props.touch ? "h-11 w-9" : "h-9 w-8"} items-center justify-center rounded-[6px] bg-raised font-mono text-[15px] leading-[20px] text-foreground focus:ring-1 focus:ring-tone-blue`}
          />
        </Field>
      </If>

      <Field label="Name for this machine (optional)">
        <Input testID="pair-name" class={NAME_INPUT} placeholder="mbp" value={name()} autoCorrect={false} onChange={(e) => name.set(e.value)} />
      </Field>

      <View class="flex-row items-center gap-2">
        <ActionButton testID="pair-submit" label="Pair" kind="primary" size={size()} disabled={!ready()} busy={busy()} onPress={() => void pair()} />
        <If when={busy()}>
          <ActionButton testID="pair-stop" label="Cancel" kind="ghost" size={size()} onPress={cancelPairing} />
        </If>
      </View>
      <If when={stepView()}>
        {(v) => (
          <View testID="pair-progress" class="flex-row items-center gap-2">
            <If when={v().status}>
              <StatusIndicator status={v().status!} />
            </If>
            <Label testID={`pair-step-${step()?.step ?? "none"}`} size="sm" tone={v().tone}>{v().text}</Label>
          </View>
        )}
      </If>
      <If when={cancelled() && !busy()}>
        <Label testID="pair-cancelled" size="sm" tone="muted">Pairing cancelled.</Label>
      </If>
      <If when={error()}>
        {(e) => (
          <View class="gap-0.5">
            <Label testID="pair-error" size="sm" tone="red">{friendlyPairError(e()).text}</Label>
            <If when={friendlyPairError(e()).detail}>
              <Label testID="pair-error-detail" size="sm" tone="faint">{friendlyPairError(e()).detail!}</Label>
            </If>
          </View>
        )}
      </If>
      <If when={result()}>
        <View testID="pair-result" class="flex-row items-center gap-2">
          <StatusIndicator status="done" />
          <Label size="sm" tone="text">{pairedLine(result()!)}</Label>
        </View>
      </If>
    </InsetCard>
  );
}

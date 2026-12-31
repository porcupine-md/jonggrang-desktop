// Pair a machine (§5.7 Pair Machine…, §6.6): a jonggrang://pair link, a jgt1
// ticket + code, or a lite address + host id + code. NSH has no camera / QR
// scanner widget, so mobile pastes the link too (bridge/API_GAPS.txt).
import { signal, View } from "nsh";
import { Input, OtpInput } from "nsh/base";
import type { Machine, PairOffer, Store } from "../../store";
import { Badge, Button, Mono, SegmentedControl, TEXT_SIZE } from "../../ui";
import { cleanCode, day, isPairUri, pairedLine } from "./model";

type Method = "link" | "ticket" | "lite";

const INPUT = `h-8 rounded-sm border border-border bg-background px-2 font-mono ${TEXT_SIZE.sm} text-foreground`;
const CODE_LEN = 8;

export interface PairingProps {
  store: Store;
  /** Mobile: touch sizes and the "printed by jonggrang tunnel pair" hint. */
  touch?: boolean;
  /** Called with the new machine after a successful pairing. */
  onPaired?: (m: Machine) => void;
  onCancel?: () => void;
}

function Field(props: { label: string; children: import("nsh").JSX.Element }) {
  return (
    <View class="gap-1">
      <Mono size="xs" tone="subtext">{props.label}</Mono>
      {props.children}
    </View>
  );
}

export function Pairing(props: PairingProps) {
  const method = signal<Method>("link");
  const link = signal("");
  const ticket = signal("");
  const addr = signal("");
  const hostId = signal("");
  const code = signal("");
  const name = signal("");
  const busy = signal(false);
  const error = signal<string | null>(null);
  const result = signal<Machine | null>(null);
  const offer = signal<PairOffer | null>(null);

  const inspect = async (text: string) => {
    link.set(text);
    offer.set(null);
    error.set(null);
    if (!isPairUri(text)) return;
    try {
      offer.set(await props.store.inspectUri(text.trim()));
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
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

  const pair = async () => {
    if (!ready() || busy()) return;
    busy.set(true);
    error.set(null);
    result.set(null);
    const n = name().trim() || undefined;
    try {
      const s = props.store;
      const m =
        method() === "link"
          ? await s.pairUri(link().trim(), n)
          : method() === "ticket"
            ? await s.pair(ticket().trim(), cleanCode(code()), n)
            : await s.pairLite(addr().trim(), hostId().trim(), cleanCode(code()), n);
      result.set(m);
      code.set("");
      props.onPaired?.(m);
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    } finally {
      busy.set(false);
    }
  };

  const size = () => (props.touch ? "lg" : "md");

  return (
    <View testID="pairing" class="gap-3 rounded-md border border-border bg-card p-4">
      <View class="flex-row items-center justify-between">
        <Mono bold size="base">Pair a machine</Mono>
        <If when={props.onCancel}>
          <Button testID="pair-cancel" label="Cancel" variant="ghost" size="sm" onPress={props.onCancel} />
        </If>
      </View>
      <Mono size="xs" tone="muted">
        {props.touch
          ? "On the host run `jonggrang tunnel pair`, then paste the jonggrang://pair link it prints (or its ticket and code)."
          : "On the host run `jonggrang tunnel pair` and paste the jonggrang://pair link, or the jgt1… ticket and its code."}
      </Mono>
      <SegmentedControl
        testID="pair-method"
        size={props.touch ? "lg" : "md"}
        segments={[
          { id: "link", label: "Link" },
          { id: "ticket", label: "Ticket + code" },
          { id: "lite", label: "Lite address" },
        ]}
        value={method()}
        onChange={(id) => {
          method.set(id as Method);
          error.set(null);
        }}
      />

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
        <If when={offer()}>
          {(o) => (
            <View testID="pair-offer" class="flex-row flex-wrap items-center gap-2">
              <Mono size="xs" tone="subtext">{`${o().name ?? "host"} · ${o().host_id.slice(0, 12)} · ${o().transport}`}</Mono>
              <If when={o().mode}>
                <Badge label={o().mode!} tone="info" />
              </If>
              <If when={o().expired} else={<Mono size="xs" tone="muted">{o().expires ? `code valid until ${day(o().expires)}` : ""}</Mono>}>
                <Badge testID="pair-expired" label="code expired" tone="error" />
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
            cellClass={`${props.touch ? "h-11 w-9" : "h-8 w-7"} items-center justify-center rounded-sm border border-border font-mono ${TEXT_SIZE.base} text-foreground focus:border-ring`}
          />
        </Field>
      </If>

      <Field label="Name for this machine (optional)">
        <Input testID="pair-name" class={INPUT} placeholder="mbp" value={name()} autoCorrect={false} onChange={(e) => name.set(e.value)} />
      </Field>

      <View class="flex-row items-center gap-3">
        <Button testID="pair-submit" label="Pair" variant="primary" size={size()} disabled={!ready()} busy={busy()} onPress={() => void pair()} />
        <If when={busy()}>
          <Mono testID="pair-waiting" size="xs" tone="info">◌ Waiting for approval on the host…</Mono>
        </If>
      </View>
      <If when={error()}>
        <Mono testID="pair-error" size="xs" tone="error">{`✖ ${error()}`}</Mono>
      </If>
      <If when={result()}>
        <Mono testID="pair-result" size="xs" tone="ok">{`● ${pairedLine(result()!)}`}</Mono>
      </If>
    </View>
  );
}

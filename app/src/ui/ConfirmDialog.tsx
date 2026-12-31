// One confirm / form dialog for every action (README §5.8): a title, what
// happens, optional fields, Cancel and the action button. A refused action
// stays open with the host's error (never retried).
//
// Test IDs come from `testID` (default "confirm-dialog"): the dialog itself,
// then `<testID>-title`, `-message`, `-error`, `-cancel`, `-confirm` and
// `-field-<field id>`.
import { effect, signal, Text, untracked, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { Button } from "./Controls";
import { Mono } from "./Mono";
import { TEXT_SIZE } from "./tokens";
import { errorText } from "./errors";

export interface DialogField {
  id: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  value?: string;
}

export interface ConfirmSpec {
  title: string;
  /** What happens; omitted shows no message line. */
  message?: string;
  confirmLabel: string;
  /** Red action button (stop, cancel, reject…). */
  destructive?: boolean;
  fields?: DialogField[];
  /** Runs the action with the field values; a rejection is shown in the dialog. */
  run: (values: Record<string, string>) => Promise<unknown>;
}

export interface ConfirmDialogProps {
  spec: ConfirmSpec | null;
  onClose: () => void;
  testID?: string;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const values = signal<Record<string, string>>({});
  const error = signal<string | null>(null);
  const busy = signal(false);
  const id = (part?: string) => {
    const base = props.testID ?? "confirm-dialog";
    return part ? `${base}-${part}` : base;
  };

  // Reset the form whenever a new spec opens.
  effect(() => {
    const spec = props.spec;
    untracked(() => {
      const init: Record<string, string> = {};
      for (const f of spec?.fields ?? []) init[f.id] = f.value ?? "";
      values.set(init);
      error.set(null);
      busy.set(false);
    });
  });

  const missing = () => (props.spec?.fields ?? []).some((f) => f.required && !(values()[f.id] ?? "").trim());

  async function confirm() {
    const spec = props.spec;
    if (!spec || busy()) return;
    if (missing()) {
      error.set("Fill in the required fields.");
      return;
    }
    busy.set(true);
    error.set(null);
    try {
      await spec.run(values());
      if (props.spec === spec) props.onClose();
    } catch (e) {
      error.set(errorText(e));
    } finally {
      busy.set(false);
    }
  }

  return (
    <Dialog
      testID={id()}
      open={props.spec !== null}
      role="alertdialog"
      accessibilityLabel={props.spec?.title}
      accessibilityDescription={props.spec?.message}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropClass="bg-crust/60"
      class="m-auto w-96 max-w-full flex-col gap-3 rounded-(--radius) border border-ring bg-popover p-4 shadow-md"
    >
      <Text testID={id("title")} class={`${TEXT_SIZE.lg} font-semibold text-popover-foreground`}>
        {props.spec?.title ?? ""}
      </Text>
      <If when={props.spec?.message}>
        <Text testID={id("message")} class={`${TEXT_SIZE.sm} text-muted-foreground`}>{props.spec!.message!}</Text>
      </If>
      <Each of={props.spec?.fields ?? []}>
        {(f) => (
          <View class="flex-col gap-1">
            <Mono size="xs" tone="muted">{f().label + (f().required ? " *" : "")}</Mono>
            <Input
              testID={id(`field-${f().id}`)}
              value={values()[f().id] ?? ""}
              placeholder={f().placeholder}
              multiline={f().multiline}
              accessibilityLabel={f().label}
              onChange={(e) => values.set({ ...values(), [f().id]: e.value })}
              class={`rounded-sm border border-input bg-background px-2 font-mono ${TEXT_SIZE.sm} text-foreground ${f().multiline ? "h-20" : "h-8"}`}
            />
          </View>
        )}
      </Each>
      <If when={error()}>
        <Mono testID={id("error")} size="xs" tone="error">{`✖ ${error()}`}</Mono>
      </If>
      <View class="flex-row justify-end gap-2 pt-1">
        <Button testID={id("cancel")} label="Cancel" variant="outline" onPress={() => props.onClose()} />
        <Button
          testID={id("confirm")}
          label={props.spec?.confirmLabel ?? "OK"}
          variant={props.spec?.destructive ? "destructive" : "primary"}
          busy={busy()}
          disabled={busy()}
          onPress={() => void confirm()}
        />
      </View>
    </Dialog>
  );
}

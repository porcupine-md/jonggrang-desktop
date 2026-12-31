// Destructive confirm (README §5.8): an alertdialog that says what happens,
// Cancel and a destructive action button. A refused action stays open with
// the host's error (never retried). Same pattern as board/ActionDialog.
import { effect, signal, Text, untracked, View } from "nsh";
import { Dialog } from "nsh/base";
import { Button, Mono, TEXT_SIZE } from "../../ui";

export interface ConfirmSpec {
  title: string;
  message: string;
  confirmLabel: string;
  /** Runs the action; a rejection is shown in the dialog. */
  run: () => Promise<unknown>;
}

export interface ConfirmDialogProps {
  spec: ConfirmSpec | null;
  onClose: () => void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const error = signal<string | null>(null);
  const busy = signal(false);

  effect(() => {
    void props.spec;
    untracked(() => {
      error.set(null);
      busy.set(false);
    });
  });

  async function confirm() {
    const spec = props.spec;
    if (!spec || busy()) return;
    busy.set(true);
    error.set(null);
    try {
      await spec.run();
      if (props.spec === spec) props.onClose();
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    } finally {
      busy.set(false);
    }
  }

  return (
    <Dialog
      testID="confirm-dialog"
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
      <Text testID="confirm-title" class={`${TEXT_SIZE.lg} font-semibold text-popover-foreground`}>
        {props.spec?.title ?? ""}
      </Text>
      <Text testID="confirm-message" class={`${TEXT_SIZE.sm} text-muted-foreground`}>{props.spec?.message ?? ""}</Text>
      <If when={error()}>
        <Mono testID="confirm-error" size="xs" tone="error">{`✖ ${error()}`}</Mono>
      </If>
      <View class="flex-row justify-end gap-2 pt-1">
        <Button testID="confirm-cancel" label="Cancel" variant="outline" onPress={() => props.onClose()} />
        <Button
          testID="confirm-ok"
          label={props.spec?.confirmLabel ?? "OK"}
          variant="destructive"
          busy={busy()}
          disabled={busy()}
          onPress={() => void confirm()}
        />
      </View>
    </Dialog>
  );
}

/** "Stop worker-2? It is working on design-spec and loses its context." */
export function stopSpec(name: string, taskId: string | null | undefined, run: () => Promise<unknown>): ConfirmSpec {
  return {
    title: `Stop ${name}?`,
    message: taskId
      ? `It is working on ${taskId} and loses its context.`
      : "It loses its context.",
    confirmLabel: "Stop Agent",
    run,
  };
}

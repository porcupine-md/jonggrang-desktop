// The pane's own content in a Terminal widget (never candi's chrome).
//
// Renderer seam: today the store polls `pane_read` (plain text, no ANSI) into
// `store.paneText()`. A `PaneSource` turns whatever the host gives into bytes
// for the terminal: `plainTextSource` writes the new tail when the text only
// grew, else resets and redraws. When the operator API gets a per-pane ANSI
// stream (API_GAPS.txt), add a source that writes the stream's chunks as they
// come and pass it as `source`; nothing else here changes.
import { effect, signal, Text, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { TEXT_SIZE } from "../../ui";

/** Feeds a terminal from the host's pane content. */
export interface PaneSource {
  /** Called whenever the polled text changes; writes to the terminal what changed. */
  update(term: Pick<TerminalRef, "write" | "reset">, text: string): void;
}

/** A plain-text source: newline → CRLF, append when the text only grew, else redraw. */
export function plainTextSource(): PaneSource {
  let shown = "";
  return {
    update(term, text) {
      if (text === shown) return;
      const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");
      if (shown && text.startsWith(shown)) term.write(crlf(text.slice(shown.length)));
      else {
        term.reset();
        term.write(crlf(text));
      }
      shown = text;
    },
  };
}

export interface PaneViewProps {
  /** The pane's current text (from `store.paneText()`). */
  text: string;
  /** Terminal input (keys and typed text); omit for a read-only view. */
  onData?: (data: string) => void;
  fontSize?: number;
  source?: PaneSource;
  label?: string;
  testID?: string;
}

export function PaneView(props: PaneViewProps) {
  const source = props.source ?? plainTextSource();
  const term = signal<TerminalRef | null>(null);
  effect(() => {
    const t = term();
    const text = props.text;
    if (t) source.update(t, text);
  });
  const id = props.testID ?? "pane-view";
  return (
    <View testID={id} class="flex-1 bg-background p-3">
      <Terminal
        testID={`${id}-terminal`}
        ref={(r: TerminalRef) => term.set(r)}
        class="flex-1"
        fontSize={props.fontSize ?? 13}
        readOnly={!props.onData}
        accessibilityLabel={props.label ?? "Pane"}
        onData={props.onData ? (e) => props.onData!(e.data) : undefined}
      />
      {/* The last line for screen readers and tests (the Terminal's cells are not text views). */}
      <Text testID={`${id}-last`} class={`hidden ${TEXT_SIZE.xs} text-muted-foreground`}>
        {props.text.replace(/\s+$/, "").split("\n").pop() ?? ""}
      </Text>
    </View>
  );
}

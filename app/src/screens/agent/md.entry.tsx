// Test entry: agent markdown in a Conversation (markdown.test.tsx, md-tables). The replies are
// shaped after real agent output: the user's screenshot (a GFM table of endpoints with inline
// code), a Claude summary (headings, task list, quote, rule, links, nested list, a code fence) and
// a Pi status table. `stream-next` grows the last reply line by line, as a streaming host does.
import { colorScheme, mount, setColorScheme, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import type { TranscriptItem } from "../../store";
import { CLAUDE_REPLY, PI_REPLY, SHOT_TABLE, WIDE_TABLE } from "./mdSamples";
import { TranscriptList } from "./Transcript";

const STREAM = ["Streaming table:", "", "| Step | Result |", "|---|---|", "| build | ok |", "| test | 12 passed |"];

const step = signal(0);
const items = (): TranscriptItem[] => [
  { type: "user", text: "Test all endpoints and report." },
  { type: "assistant", text: SHOT_TABLE },
  { type: "assistant", text: CLAUDE_REPLY },
  { type: "assistant", text: PI_REPLY },
  { type: "assistant", text: WIDE_TABLE },
  ...(step() > 0 ? [{ type: "assistant" as const, text: STREAM.slice(0, step()).join("\n") }] : []),
];

mount(() => (
  <Window id="main" title="Markdown">
    {() => (
      <View class="flex-1 bg-background">
        <TranscriptList items={items()} agent="worker-1" />
        <View class="absolute bottom-0 left-0 flex-row">
          <View testID="scheme-toggle" role="button" onPress={() => setColorScheme(colorScheme() === "dark" ? "light" : "dark")} class="h-1 w-1" />
          <View testID="stream-next" role="button" onPress={() => step.set(Math.min(STREAM.length, step() + 1))} class="h-1 w-1" />
        </View>
        <Text testID="stream-step" class="absolute bottom-0 right-0 opacity-0 text-foreground">{String(step())}</Text>
      </View>
    )}
  </Window>
));

// Perf entry for design/v6-PERF.md C1 (palette.perf.test.tsx): <Overlays> over a
// 90-task mock board that keeps changing while the palette is open. Every 100 ms
// the mock adds a task or flips an agent's status (each one a host event the
// store applies, as on a busy real board). A 50 ms timer measures how late the
// JS thread runs (lag) and splits it into "closed" and "open" buckets; the open
// time is from the button press to the palette's first layout pass.
import { computed, mount, signal, Text, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { MockBackend, setStore, v4Data } from "../../store";
import { keymap } from "../../shell/menu";
import { Button } from "../../ui";
import type { ShellApi } from "../types";
import { createOverlayController, Overlays } from "./index";

const FAST = { teamDebounceMs: 10, paneTickMs: 50, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 50 };
const data = v4Data();
const STATUSES = ["queued", "claimed", "done", "review", "blocked"];
const AGENTS = data.board.agents.map((a) => a.name);
for (let i = 1; data.board.tasks.length < 90; i++) {
  const id = `perf-${i}`;
  const status = STATUSES[i % STATUSES.length];
  const assignee = status === "queued" ? undefined : AGENTS[i % AGENTS.length];
  const title = `Perf task ${i}: make the ${["login", "board", "palette", "sidebar", "inbox"][i % 5]} flow faster`;
  data.tasks[id] = { id, title, status, assignee, goal: title } as (typeof data.tasks)[string];
  data.board.tasks.push({ id, title, status, assignee });
}
const mock = new MockBackend(data);
const store = setStore(mock, FAST);
void store.connect("devbox", "app").catch(() => {});

// --- churn: one host event every 100 ms while `churn` is on ---
let churning = false;
let n = 0;
setInterval(() => {
  if (!churning) return;
  n += 1;
  if (n % 2 === 0) void mock.taskAdd({ title: `Churn task ${n}: tidy the ${n % 3 ? "store" : "shell"}`, id: `churn-${n}` });
  else mock.setAgentStatus(AGENTS[n % AGENTS.length], ["working", "idle", "needs-you"][n % 3]);
}, 100);

// --- lag: a 50 ms timer; lag = how late each tick ran ---
const TICK = 50;
let open = false;
let last = Date.now();
const lag = { closedMax: 0, openMax: 0, openOver150: 0, openTicks: 0 };
setInterval(() => {
  const now = Date.now();
  const late = Math.max(0, now - last - TICK);
  last = now;
  if (open) {
    lag.openTicks += 1;
    lag.openMax = Math.max(lag.openMax, late);
    if (late > 150) lag.openOver150 += 1;
  } else lag.closedMax = Math.max(lag.closedMax, late);
}, TICK);

const stats = signal("");
let openMs = -1;
// Published every 500 ms (a button would sit under the palette's scrim).
setInterval(() => stats.set(JSON.stringify({ ...lag, openMs, tasks: store.tasks().length, events: n })), 500);
const controller = createOverlayController();
const shell: ShellApi = {
  open: () => {},
  back: () => {},
  layout: computed(() => (windowSize().width < 640 ? "mobile" : windowSize().width < 1024 ? "tablet" : "desktop")),
  inspect: () => {},
  openPalette: () => controller.openPalette(),
};

mount(() => (
  <Window id="main">
    {() => (
      <View testID="root" class="flex-1 flex-col gap-2 bg-background p-4">
        <View class="flex-row gap-2">
          <Button testID="btn-churn" label="Churn" onPress={() => (churning = true)} />
          <Button
            testID="btn-palette"
            label="Palette"
            onPress={() => {
              const t0 = Date.now();
              controller.openPalette();
              open = true;
              // The first tick after the open's synchronous render is when the palette is on screen.
              setTimeout(() => (openMs = Date.now() - t0), 0);
            }}
          />
        </View>
        <Text testID="tasks" class="text-foreground">{String(store.tasks().length)}</Text>
        <Text testID="stats" class="text-foreground">{stats()}</Text>
        <Overlays store={store} shell={shell} controller={controller} keymap={keymap} />
      </View>
    )}
  </Window>
));

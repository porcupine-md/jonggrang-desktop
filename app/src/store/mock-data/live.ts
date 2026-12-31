// The demo host's clock: while online, panes grow on a timer and agents
// change status (each change emits the events a real host would). Started by
// MockBackend.demo(); tests never run it.

import type { MockBackend } from "../mock";
import * as sb from "./scrollback";
import type { MockPrompt } from "./demo";

const lines = (...l: string[]) => l.join("\n") + "\n";

/** Agent panes that print while working: pane id → chunks, cycled. */
const CHUNKS: Record<string, string[]> = {
  "w1:p2": sb.worker1Chunks,
  "w1:p3": sb.worker2Chunks,
  "w1:p5": sb.reviewerChunks,
  "w3:p1": [
    lines("⏺ Bash(npx @redocly/cli lint docs/openapi.yaml)", "  ⎿  docs/openapi.yaml: validated in 88ms", ""),
    lines("⏺ Update(docs/openapi.yaml)", "  ⎿  Updated docs/openapi.yaml with 12 additions", ""),
    lines("✻ Working… (41s · ↑ 4.2k tokens · esc to interrupt)", ""),
  ],
};

const WORKER1_PROMPT: MockPrompt = {
  agent: "worker-1",
  yes: lines("  ⎿  (no output)", "", "⏺ Deleted the stale snapshot; re-running the login tests.", "", "✻ Working… (3s · ↑ 410 tokens · esc to interrupt)", ""),
  no: lines("  ⎿  User rejected the command", "", "⏺ OK, I'll update the snapshot in place with --update instead.", ""),
};

const WORKER1_ASK =
  lines(
    "⏺ Bash(rm src/login/__snapshots__/Form.test.tsx.snap)",
    "",
    "╭──────────────────────────────────────────────────────────────╮",
    "│ Bash command                                                 │",
    "│                                                              │",
    "│   rm src/login/__snapshots__/Form.test.tsx.snap              │",
    "│   Remove the outdated snapshot of the login form             │",
    "│                                                              │",
    "│ Do you want to proceed?                                      │",
    "│ ❯ 1. Yes                                                     │",
    "│   2. Yes, and don't ask again for rm commands in this project│",
    "│   3. No, and tell Claude what to do differently (esc)        │",
    "╰──────────────────────────────────────────────────────────────╯",
  ) + "Allow Bash(rm src/login/__snapshots__/Form.test.tsx.snap)? (y/n)\n";

/** One scripted step: at tick `at` (counted from going online), do `run`. */
interface Step {
  at: number;
  run: (m: MockBackend) => void;
}

const STEPS: Step[] = [
  // What the host reports right after attach: these mark the panes unread.
  {
    at: 1,
    run: (m) => {
      m.setAgentStatus("w1:p3", "blocked", "working");
      m.setAgentStatus("w1:p4", "done", "working");
      m.setAgentStatus("w1:p6", "error", "working");
    },
  },
  { at: 8, run: (m) => (m.setAgentStatus("w1:p1", "working", "idle"), m.appendPane("w1:p1", sb.leadChunks[0])) },
  { at: 14, run: (m) => m.setAgentStatus("w1:p1", "idle", "working") },
  {
    at: 20,
    run: (m) => {
      m.appendPane("w1:p5", lines("⏺ jonggrang - review_approve (MCP)(task: \"rate-limit\")", "  ⎿  Approved rate-limit (lane code). Task is done.", "", "⏺ rate-limit approved. Nothing else in my lane.", "", "> "));
      m.setTaskStatus("rate-limit", "done", "review", "approved");
      m.setAgentStatus("w1:p5", "idle", "working");
    },
  },
  { at: 24, run: (m) => (m.setAgentStatus("w1:p1", "working", "idle"), m.appendPane("w1:p1", sb.leadChunks[1])) },
  { at: 28, run: (m) => m.setAgentStatus("w1:p1", "idle", "working") },
  {
    at: 34,
    run: (m) => {
      m.appendPane("w1:p2", WORKER1_ASK);
      m.data.extras!.prompts["w1:p2"] = WORKER1_PROMPT;
      m.setAgentStatus("w1:p2", "blocked", "working");
    },
  },
  { at: 18, run: (m) => m.ci("run", { workflow: "test", branch: "main", sha: "4f2a9c1e", conclusion: "success" }) },
  { at: 30, run: (m) => m.notify("worker-1 needs you", "allow rm -rf build/?") },
  { at: 46, run: (m) => m.ci("run", { workflow: "lint", branch: "login-form", sha: "b81d07aa", conclusion: "failure" }) },
  { at: 40, run: (m) => (m.setAgentStatus("w1:p1", "working", "idle"), m.appendPane("w1:p1", sb.leadChunks[2])) },
  { at: 44, run: (m) => m.setAgentStatus("w1:p1", "idle", "working") },
  {
    at: 50,
    run: (m) => {
      m.appendPane("w1:p5", lines("[jonggrang] board update: api-auth is waiting for a human approval", "", "> "));
      m.ledger("task", "note", "login-form", "worker-1");
    },
  },
];

/** Runs the demo clock; returns a stop function. */
export function runLive(m: MockBackend, tickMs = 1500): () => void {
  let tick = 0;
  const cursor: Record<string, number> = {};
  const timer = setInterval(() => {
    if (m.connState().state !== "online") {
      tick = 0;
      return;
    }
    tick += 1;
    for (const s of STEPS) if (s.at === tick) s.run(m);

    // Shells: the dev server and the API log print on their own.
    m.appendPane("w1:p7", sb.shellBuildChunk());
    if (tick % 2 === 0) m.appendPane("w2:p1", sb.shellOpsChunk());

    // Working agents print their next chunk every few ticks, staggered.
    let i = 0;
    for (const p of m.data.panes) {
      i += 1;
      const chunks = CHUNKS[p.id];
      if (!chunks || p.agent?.status !== "working" || (tick + i) % 3 !== 0) continue;
      const n = cursor[p.id] ?? 0;
      cursor[p.id] = n + 1;
      m.appendPane(p.id, chunks[n % chunks.length]);
    }
  }, tickMs);
  return () => clearInterval(timer);
}

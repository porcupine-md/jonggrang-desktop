// v4 fixtures (design/v4-SPEC.md §2, §3.5): a board with an agent in every
// status, for the screens' tests. `MockBackend.v4()` serves it.
//
//   lead       idle        no task
//   worker-1   needs-you   Claude permission box on screen (+ a host confirm on its pane)
//   worker-2   needs-you   Claude asks a question (free text)
//   worker-3   working     program_status working, task running
//   worker-4   failed      task in review after a failed gate (gate log below), pi
//   worker-5   blocked     task waiting on a dep
//   worker-6   done        task done, pane unseen
//   worker-7   needs-you   its task waits in approval for the user's `product` lane
//   reviewer   idle        holds the `code` lane
//
// The screens come from the bridge's fixtures (bridge/tests/fixtures/screens),
// so the real parsers see what a real Claude Code / pi pane shows.

import type { Agent, Pane, ProgramStatus, ReviewQueue, TaskDetail } from "../types";
import type { MockData } from "../mock";

const lines = (...l: string[]) => l.join("\n") + "\n";
const RULE = "─".repeat(100);

const claudeBanner = (model: string) => lines(" ▐▛███▛█   Claude Code v2.1.336", `▝▜██████▀  ${model} · Claude Team`, " ▝▝   ▝▝   ~/code/app", "");

/** Pane screens by agent name. */
export const V4_SCREENS = {
  permission:
    claudeBanner("Sonnet 5.5") +
    lines(
      "❯ You are worker-1. Call task_next and do the task.",
      "",
      "● jonggrang - task_next (MCP)",
      "  ⎿  Claimed task login-form.",
      "     Leased: src/login/**",
      "",
      "● The login tests fail on a stale build cache. I'll clear it and re-run them.",
      "",
      "● Bash(rm -rf target/ node_modules/.cache)",
      "  ⎿  Running…",
      "",
      RULE,
      " Bash command",
      "",
      "   rm -rf target/ node_modules/.cache",
      "   Clear the stale build cache before re-running the login tests",
      "",
      " Do you want to proceed?",
      " ❯ 1. Yes",
      "   2. Yes, and don't ask again for rm commands in /home/me/code/app",
      "   3. No, and tell Claude what to do differently (esc)",
    ),
  question:
    claudeBanner("Opus 5.5") +
    lines(
      "❯ Plan the signup work.",
      "",
      "● Read(src/signup/index.tsx)",
      "  ⎿  Read 120 lines",
      "",
      "● Bash(npm test -- src/signup)",
      "  ⎿  Error: Exit code 1",
      "     FAIL src/signup/form.test.tsx",
      "     1 failed, 12 passed",
      "",
      "● The form test still fails because the API returns 403 for the demo account.",
      "  Should I mock the API in the test, or do you want me to fix the demo account on the server?",
      "",
      "✻ Worked for 38s · done 10:12 AM",
      "",
      RULE,
      "❯",
      RULE,
      "  ⏵⏵ bypass permissions on (shift+tab to cycle)",
    ),
  working:
    claudeBanner("Sonnet 5.5") +
    lines(
      "❯ You are worker-3. Call task_next and do the task.",
      "",
      "● Read(src/api/routes.ts)",
      "  ⎿  Read 88 lines",
      "",
      "● Update(src/api/routes.ts)",
      "  ⎿  Updated src/api/routes.ts with 12 additions and 3 removals",
      "",
      "· Reticulating… (1m 43s · ↓ 8.0k tokens · thought for 1s)",
      "",
      RULE,
      "❯",
      RULE,
      "  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc to interrupt",
    ),
  idle:
    claudeBanner("Sonnet 5.5") +
    lines("❯ Wait for the board.", "", "● Waiting for tasks.", "", "✻ Worked for 2s · done 9:58 AM", "", RULE, "❯", RULE),
  piIdle: lines(" $ npm test", " ✗ 3 failed", "", "~/code/app (main)", "↑6.0k ↓225 R51k $0.039 3.1%/500k (auto)"),
  yesNo: lines(
    " I will remove the old build output before the gate runs.",
    " $ make clean-all",
    " This removes build/, dist/ and the local cache.",
    " Continue? (y/n)",
    RULE,
    RULE,
    "~/code/app (main)",
    "↑6.0k ↓225 R51k CH99.0% $0.039 (sub) 3.1%/500k (auto)",
  ),
};

/** Which v4 state each fixture agent is in. */
export const V4_AGENTS = {
  lead: "idle",
  "worker-1": "needs-you",
  "worker-2": "needs-you",
  "worker-3": "working",
  "worker-4": "failed",
  "worker-5": "blocked",
  "worker-6": "done",
  "worker-7": "needs-you",
  reviewer: "idle",
} as const;

const GATE_LOG = lines(
  "$ cd app && npm test",
  "> app@1.0.0 test",
  " PASS src/api/routes.test.ts",
  " FAIL src/billing/invoice.test.ts",
  "   ● invoice › rounds totals to cents",
  "     expected 10.01, received 10.005",
  "Tests: 1 failed, 41 passed, 42 total",
  "gate failed: exit 1",
);

export function v4Data(): MockData {
  const tasks: TaskDetail[] = [
    { id: "login-form", title: "Login form", status: "running", assignee: "worker-1", goal: "Build the login form.", paths: ["src/login/**"], accept: "cd app && npm test" },
    { id: "signup", title: "Signup flow", status: "running", assignee: "worker-2", goal: "Signup with email.", paths: ["src/signup/**"] },
    { id: "api-routes", title: "API routes", status: "running", assignee: "worker-3", goal: "REST routes.", paths: ["src/api/**"] },
    { id: "billing", title: "Invoice totals", status: "review", assignee: "worker-4", goal: "Round invoice totals.", paths: ["src/billing/**"], accept: "cd app && npm test" },
    { id: "docs", title: "Write docs", status: "waiting", assignee: "worker-5", deps: ["api-routes"], goal: "API docs." },
    { id: "theme", title: "Dark theme", status: "done", assignee: "worker-6", goal: "Theme tokens." },
    { id: "api-auth", title: "Auth API", status: "approval", assignee: "worker-7", goal: "Token endpoint." },
    { id: "search", title: "Search", status: "queued", deps: ["api-routes"] },
  ];
  const agent = (id: string, name: string, role: string, harness: string, status: string, pane: string, task: string | null): Agent => ({
    id,
    name,
    role,
    kind: harness,
    harness,
    status,
    pane,
    task,
    model: harness === "pi" ? "gpt-5" : "sonnet",
    context_used: 0.3,
  });
  const agents: Agent[] = [
    agent("a1", "lead", "lead", "claude", "idle", "w1:p1", null),
    agent("a2", "worker-1", "worker", "claude", "working", "w1:p2", "login-form"),
    agent("a3", "worker-2", "worker", "claude", "idle", "w1:p3", "signup"),
    agent("a4", "worker-3", "worker", "claude", "working", "w1:p4", "api-routes"),
    agent("a5", "worker-4", "worker", "pi", "idle", "w1:p5", null),
    agent("a6", "worker-5", "worker", "claude", "idle", "w1:p6", "docs"),
    agent("a7", "worker-6", "worker", "claude", "idle", "w1:p7", null),
    agent("a8", "worker-7", "worker", "pi", "idle", "w1:p8", null),
    { ...agent("a9", "reviewer", "reviewer", "claude", "idle", "w1:p9", null), focus: "code" },
  ];
  const ps = (state: string, extra: Partial<ProgramStatus> = {}): ProgramStatus => ({ state, seen: true, source: "agent", app: "claude", ...extra });
  const pane = (n: number, a: Agent, status: ProgramStatus, unseen = false): Pane => ({
    id: `w1:p${n}`,
    workspace: "w1",
    tab: "w1:t1",
    title: a.name,
    focused: n === 1,
    kind: "agent",
    project: "app",
    agent: { name: a.name, role: a.role ?? undefined, status: a.status ?? undefined, project: "app" },
    program_status: status,
    unseen,
  });
  const panes: Pane[] = [
    pane(1, agents[0], ps("idle")),
    pane(2, agents[1], ps("blocked", { kind: "permission", msg: "Bash: rm -rf target/" })),
    pane(3, agents[2], ps("idle")),
    pane(4, agents[3], ps("working", { msg: "Reticulating…" })),
    pane(5, agents[4], ps("idle", { app: "pi" })),
    pane(6, agents[5], ps("idle")),
    pane(7, agents[6], ps("done", { seen: false }), true),
    pane(8, agents[7], ps("idle", { app: "pi" })),
    pane(9, agents[8], ps("idle")),
  ];
  const reviewQueue: ReviewQueue = {
    project: "/home/me/code/app",
    approvals: [
      {
        task: "api-auth",
        title: "Auth API",
        assignee: "worker-7",
        commit: "api-auth: Auth API",
        lanes: [
          { lane: "code", approved: true, reviewer: "reviewer", since: 1767182400 },
          { lane: "product", approved: false, reviewer: null, since: null },
        ],
      },
    ],
    reviewers: [{ id: "a9", name: "reviewer", lane: "code", harness: "claude", status: "idle", task: null }],
  };
  return {
    machines: [
      { name: "devbox", id: "b7f3c2a1d4e5", ticket: "jgt1mock", mode: "full", added: 1767139200, transport: "iroh", store: "jonggrang", lite_fallback: [] },
    ],
    projects: { session: "main", projects: [{ name: "app", path: "/home/me/code/app", running: true, workspace: "w1", session: "main" }] },
    board: {
      project: "/home/me/code/app",
      tasks: tasks.map(({ id, title, status, assignee, deps }) => ({ id, title, status, assignee, deps })),
      agents,
      leases: [
        { glob: "src/login/**", holder: "worker-1", task: "login-form" },
        { glob: "src/api/**", holder: "worker-3", task: "api-routes" },
      ],
      approvals: [],
    },
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
    workspaces: [{ id: "w1", number: 1, label: "app", focused: true, tabs: 1, panes: 9, project: "app" }],
    tabs: [{ id: "w1:t1", workspace: "w1", label: "team", focused: true, panes: 9 }],
    panes,
    paneText: {
      "w1:p1": V4_SCREENS.idle,
      "w1:p2": V4_SCREENS.permission,
      "w1:p3": V4_SCREENS.question,
      "w1:p4": V4_SCREENS.working,
      "w1:p5": V4_SCREENS.piIdle,
      "w1:p6": V4_SCREENS.idle,
      "w1:p7": V4_SCREENS.idle,
      "w1:p8": V4_SCREENS.piIdle,
      "w1:p9": V4_SCREENS.idle,
    },
    confirms: [{ id: "c1", tool: "pane_keys", why: "send keys to worker-1", pane: "w1:p2", client: "phone", secs: 600, at_ms: Date.now() }],
    gateLogs: { billing: GATE_LOG },
    reviewQueue,
  };
}

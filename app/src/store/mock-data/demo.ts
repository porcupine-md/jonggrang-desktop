// The demo host (`JG_MOCK=1`): two machines, two projects, a six-agent team
// in every status, two shells, tasks in every status with deps and leases,
// reviews, memory, diffs and a report. Tests keep using the small
// `mockData()` in mock.ts; this data is only for running the app offline.

import type { Agent, Board, TaskDetail } from "../types";
import type { MockData } from "../mock";
import * as sb from "./scrollback";

/** A pending permission prompt in a pane: what y / n (or esc) print next. */
export interface MockPrompt {
  agent: string;
  yes: string;
  no: string;
  /** Status after the answer (default working). */
  after?: string;
}

const APP = "/home/me/code/app";
/** Unix seconds `secs` before the data was made (agent ages: "· 4m"). */
const ago = (secs: number) => Math.floor(Date.now() / 1000) - secs;
const API = "/home/me/code/api";

function summaries(tasks: TaskDetail[]) {
  return tasks.map(({ id, title, status, assignee, deps }) => ({ id, title, status, assignee, deps }));
}

function appTasks(): TaskDetail[] {
  const gate = "cd app && npm test";
  return [
    { id: "scaffold", title: "App shell and router", status: "done", assignee: "worker-1", paths: ["src/app/**"], accept: gate, goal: "Router with /login, /home and a 404 page." },
    { id: "ui-field", title: "Field component", status: "done", assignee: "worker-2", paths: ["src/ui/Field.tsx"], accept: gate, goal: "A labelled text field with an error slot." },
    { id: "login-form", title: "Login form", status: "running", assignee: "worker-1", deps: ["ui-field"], paths: ["src/login/**", "src/ui/Field.tsx"], accept: "cd app && npm test -- src/login", goal: "Email + password form with inline validation, server errors and remember-me.", note: "form, validation, errors done; a11y labels left" },
    { id: "session-store", title: "Session store", status: "running", assignee: "worker-2", paths: ["src/session/**"], accept: "cd app && npm test -- src/session", goal: "Persist the session in the keychain and refresh 60s before expiry." },
    { id: "api-auth", title: "Auth API", status: "approval", assignee: "worker-3", paths: ["crates/auth/**"], accept: "cargo test -p auth", goal: "POST /token: verify argon2 hashes, mint a 15 min JWT and a refresh token." },
    { id: "rate-limit", title: "Rate limiting", status: "approval", assignee: "worker-3", paths: ["crates/gateway/**"], accept: "cargo test -p gateway", goal: "Token bucket per client IP in front of /token." },
    { id: "password-reset", title: "Password reset", status: "waiting", assignee: "worker-3", deps: ["session-store"], paths: ["src/password/**"], accept: gate, goal: "Forgot-password flow: email link, new password form.", note: "waiting on session-store (task_wait)" },
    { id: "i18n-copy", title: "Indonesian copy", status: "claimed", assignee: "worker-4", paths: ["src/i18n/**"], accept: "npm run i18n:check", goal: "Fill the missing keys in src/i18n/id.json.", note: "agent crashed: context window exhausted; 17 keys added, uncommitted" },
    { id: "oauth-google", title: "Sign in with Google", status: "blocked", assignee: "worker-4", paths: ["src/login/oauth/**"], accept: gate, goal: "OAuth redirect flow with Google.", note: "needs GOOGLE_CLIENT_ID for the dev OAuth app" },
    { id: "ci-cache", title: "Cache node_modules in CI", status: "review", assignee: null, paths: [".github/workflows/**"], accept: "act -j test", goal: "Cut CI time by caching npm and cargo.", note: "gate failed: act -j test timed out after 600s" },
    { id: "docs-auth", title: "Auth docs", status: "queued", deps: ["login-form", "api-auth", "session-store"], paths: ["docs/auth.md"], accept: "npx markdownlint docs/auth.md", goal: "How sign-in, refresh and rate limits work." },
    { id: "i18n-login", title: "Translate login", status: "queued", deps: ["login-form"], paths: ["src/i18n/login.*.json"], accept: "npm run i18n:check", goal: "Strings for the new login form in en and id." },
    { id: "magic-link", title: "Magic-link sign-in", status: "cancelled", paths: ["src/login/magic/**"], goal: "Email a one-time sign-in link.", note: "replaced by oauth-google" },
  ];
}

function appAgents(): Agent[] {
  return [
    { id: "a1", name: "lead", role: "lead", kind: "claude", status: "idle", context_used: 0.31, model: "claude-opus-5-5", last_seen: ago(7200) },
    { id: "a2", name: "worker-1", role: "worker", kind: "claude", status: "working", context_used: 0.47, model: "claude-sonnet-5-5", task: "login-form", last_seen: ago(240) },
    { id: "a3", name: "worker-2", role: "worker", kind: "claude", status: "blocked", context_used: 0.38, model: "claude-sonnet-5-5", task: "session-store", last_seen: ago(60) },
    { id: "a4", name: "worker-3", role: "worker", kind: "claude", status: "done", context_used: 0.62, model: "claude-sonnet-5-5", task: "password-reset", last_seen: ago(540) },
    { id: "a5", name: "reviewer", role: "reviewer", kind: "claude", status: "working", context_used: 0.22, model: "claude-opus-5-5", focus: "code", last_seen: ago(120) },
    { id: "a6", name: "worker-4", role: "worker", kind: "pi", status: "error", context_used: 1, model: "gpt-5.5-codex", task: "i18n-copy", last_seen: ago(720) },
  ];
}

function appBoard(tasks: TaskDetail[]): Board {
  return {
    project: APP,
    tasks: summaries(tasks),
    agents: appAgents(),
    leases: [
      { glob: "src/login/**", holder: "worker-1", task: "login-form" },
      { glob: "src/ui/Field.tsx", holder: "worker-1", task: "login-form" },
      { glob: "src/session/**", holder: "worker-2", task: "session-store" },
      { glob: "src/password/**", holder: "worker-3", task: "password-reset" },
      { glob: "src/i18n/**", holder: "worker-4", task: "i18n-copy" },
    ],
    approvals: [
      { task: "api-auth", lanes: ["code"], approved: [], by: "worker-3" },
      { task: "rate-limit", lanes: ["code"], approved: [], by: "worker-3", reviewer: "reviewer" },
    ],
  };
}

function apiTasks(): TaskDetail[] {
  return [
    { id: "openapi", title: "OpenAPI for /token", status: "running", assignee: "api-worker", paths: ["docs/openapi.yaml"], accept: "npx @redocly/cli lint docs/openapi.yaml", goal: "Document POST /token and /token/refresh." },
    { id: "db-migrate", title: "Users table migration", status: "done", assignee: "api-worker", paths: ["migrations/**"], accept: "sqlx migrate run", goal: "users(id, email, hash, created)." },
    { id: "metrics", title: "Prometheus metrics", status: "queued", deps: ["openapi"], paths: ["crates/metrics/**"], accept: "cargo test -p metrics", goal: "Request counts and latency histograms." },
  ];
}

function apiBoard(tasks: TaskDetail[]): Board {
  return {
    project: API,
    tasks: summaries(tasks),
    agents: [{ id: "a1", name: "api-worker", role: "worker", kind: "claude", status: "working", context_used: 0.18, model: "claude-sonnet-5-5", task: "openapi", last_seen: ago(180) }],
    leases: [{ glob: "docs/openapi.yaml", holder: "api-worker", task: "openapi" }],
    approvals: [],
  };
}

const agentPane = (id: string, tab: string, name: string, role: string, status: string, project = "app", focused = false) => ({
  id,
  workspace: id.split(":")[0],
  tab,
  title: name,
  cwd: project === "app" ? APP : API,
  focused,
  kind: "agent",
  project,
  agent: { name, role, status, project },
});

const WORKING_DIFF = [
  "diff --git a/src/login/Form.tsx b/src/login/Form.tsx",
  "index 3c1e9a2..8f20b7d 100644",
  "--- a/src/login/Form.tsx",
  "+++ b/src/login/Form.tsx",
  "@@ -58,8 +58,12 @@ export function LoginForm() {",
  "     try {",
  "       await login(email(), password());",
  "       navigate(\"/home\");",
  "     } catch (e) {",
  "-      error.set(\"Something went wrong\");",
  "+      error.set(e instanceof ApiError && e.status === 401",
  "+        ? \"Wrong email or password\"",
  "+        : \"Something went wrong\");",
  "     }",
  "   }",
  "+  const remember = signal(true);",
  " ",
  "diff --git a/src/login/validate.ts b/src/login/validate.ts",
  "index 51aa0c4..c09d3e1 100644",
  "--- a/src/login/validate.ts",
  "+++ b/src/login/validate.ts",
  "@@ -1,4 +1,6 @@",
  " export function validateEmail(v: string): string | null {",
  "-  return v.includes(\"@\") ? null : \"invalid\";",
  "+  if (!v.trim()) return \"Enter your email\";",
  "+  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(v)) return \"That doesn't look like an email\";",
  "+  return null;",
  " }",
  "diff --git a/src/session/store.ts b/src/session/store.ts",
  "index e2f4410..7a9b3c8 100644",
  "--- a/src/session/store.ts",
  "+++ b/src/session/store.ts",
  "@@ -6,7 +6,8 @@ import { keychain } from \"./keychain\";",
  " ",
  "-let token: string | null = null;",
  "+const token = persisted<string | null>(\"session.token\", null, keychain);",
  "+const expires = persisted<number>(\"session.expires\", 0, keychain);",
  " ",
  " export function signedIn(): boolean {",
  "diff --git a/src/login/Form.test.tsx b/src/login/Form.test.tsx",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/src/login/Form.test.tsx",
  "@@ -0,0 +1,6 @@",
  "+import { expect, test } from \"nsh/test\";",
  "+",
  "+test(\"shows the server error\", async () => {",
  "+  const app = await open(\"src/login/Form.entry.tsx\");",
  "+  expect(app.text(\"id:login-error\")).toBe(\"Wrong email or password\");",
  "+});",
  "",
].join("\n");

const TASK_DIFFS: Record<string, string> = {
  "api-auth": [
    "diff --git a/crates/auth/src/token.rs b/crates/auth/src/token.rs",
    "index 0d1c2b3..9e4c2d1 100644",
    "--- a/crates/auth/src/token.rs",
    "+++ b/crates/auth/src/token.rs",
    "@@ -15,6 +15,25 @@ use crate::hash::verify_password;",
    " ",
    " pub const ACCESS_TTL: Duration = Duration::from_secs(15 * 60);",
    " ",
    "+pub async fn issue(db: &Db, req: TokenRequest) -> Result<TokenPair, AuthError> {",
    "+    let user = match db.user_by_email(&req.email).await {",
    "+        Err(DbError::NotFound) => return Err(AuthError::BadCredentials),",
    "+        r => r?,",
    "+    };",
    "+    verify_password(&req.password, &user.hash)?;",
    "+    Ok(TokenPair::mint(&user, ACCESS_TTL)?)",
    "+}",
    "+",
    " #[cfg(test)]",
    " mod tests {",
    "     use super::*;",
    "@@ -40,3 +59,12 @@ mod tests {",
    "+    #[tokio::test]",
    "+    async fn rejects_an_unknown_email() {",
    "+        let db = Db::memory().await;",
    "+        let err = issue(&db, req(\"nobody@x.co\", \"pw\")).await.unwrap_err();",
    "+        assert!(matches!(err, AuthError::BadCredentials));",
    "+    }",
    " }",
    "diff --git a/crates/auth/Cargo.toml b/crates/auth/Cargo.toml",
    "index 77ab012..81cd3e4 100644",
    "--- a/crates/auth/Cargo.toml",
    "+++ b/crates/auth/Cargo.toml",
    "@@ -9,3 +9,4 @@ edition = \"2021\"",
    " argon2 = \"0.5\"",
    " serde = { version = \"1\", features = [\"derive\"] }",
    "+jsonwebtoken = \"9\"",
    "",
  ].join("\n"),
  "rate-limit": [
    "diff --git a/crates/gateway/src/limit.rs b/crates/gateway/src/limit.rs",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/crates/gateway/src/limit.rs",
    "@@ -0,0 +1,14 @@",
    "+/// A token bucket per client IP: `burst` tokens, refilled at `rate`/s.",
    "+pub struct Limiter {",
    "+    rate: f64,",
    "+    burst: f64,",
    "+    buckets: HashMap<IpAddr, (f64, Instant)>,",
    "+}",
    "+",
    "+impl Limiter {",
    "+    pub fn check(&mut self, ip: IpAddr, now: Instant) -> bool {",
    "+        let (tokens, last) = self.buckets.entry(ip).or_insert((self.burst, now));",
    "+        *tokens = (*tokens + now.duration_since(*last).as_secs_f64() * self.rate).min(self.burst);",
    "+        if *tokens >= 1.0 { *tokens -= 1.0; true } else { false }",
    "+    }",
    "+}",
    "diff --git a/crates/gateway/src/lib.rs b/crates/gateway/src/lib.rs",
    "index 2a3b4c5..6d7e8f9 100644",
    "--- a/crates/gateway/src/lib.rs",
    "+++ b/crates/gateway/src/lib.rs",
    "@@ -1,5 +1,7 @@",
    "+mod limit;",
    "+pub use limit::Limiter;",
    " ",
    " pub fn router() -> Router {",
    "-    Router::new().merge(auth::routes())",
    "+    Router::new().merge(auth::routes()).layer(limit_layer())",
    " }",
    "",
  ].join("\n"),
};

const FILES: Record<string, string> = {
  "README.md": "# app\n\nThe sign-in app. `npm run dev` starts it on :5173; `npm test` runs the suite.\n\nThe API lives in ../api (`cargo run`).\n",
  "src/login/Form.tsx": [
    'import { signal } from "nsh";',
    'import { Field } from "../ui/Field";',
    'import { ApiError, login } from "../api/auth";',
    'import { validateEmail } from "./validate";',
    "",
    "export function LoginForm() {",
    '  const email = signal("");',
    '  const password = signal("");',
    "  const error = signal<string | null>(null);",
    "  const remember = signal(true);",
    "",
    "  async function submit() {",
    "    const bad = validateEmail(email());",
    "    if (bad) return error.set(bad);",
    "    try {",
    "      await login(email(), password(), remember());",
    '      navigate("/home");',
    "    } catch (e) {",
    "      error.set(e instanceof ApiError && e.status === 401",
    '        ? "Wrong email or password"',
    '        : "Something went wrong");',
    "    }",
    "  }",
    "",
    "  return (",
    '    <Form onSubmit={submit} testID="login-form">',
    '      <Field label="Email" value={email} />',
    '      <Field label="Password" value={password} secure />',
    '      {() => error() && <Text testID="login-error">{error()}</Text>}',
    "    </Form>",
    "  );",
    "}",
    "",
  ].join("\n"),
  "src/login/validate.ts": [
    "export function validateEmail(v: string): string | null {",
    '  if (!v.trim()) return "Enter your email";',
    '  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(v)) return "That doesn\'t look like an email";',
    "  return null;",
    "}",
    "",
  ].join("\n"),
  "src/session/store.ts": [
    'import { persisted } from "../lib/persisted";',
    'import { keychain } from "./keychain";',
    "",
    'const token = persisted<string | null>("session.token", null, keychain);',
    'const expires = persisted<number>("session.expires", 0, keychain);',
    "",
    "export function signedIn(): boolean {",
    "  return token() !== null && expires() > Date.now();",
    "}",
    "",
  ].join("\n"),
  "docs/auth.md": "# Auth\n\n(waiting on docs-auth)\n",
};

const MEMORY = [
  { id: "01MB60A1", kind: "decision", title: "Sessions live in the keychain, never localStorage", body: "Tokens in localStorage leak to any XSS. src/session/keychain.ts wraps the platform keychain; web falls back to an httpOnly cookie.", about: ["src/session/**"], links: ["01MB60A2"], by: { task: "session-store", agent: "a3" }, created: "2026-12-31T13:41:00Z" },
  { id: "01MB60A2", kind: "gotcha", title: "vitest caches a renamed module under node_modules/.cache", body: "After renaming src/session/keychain.*, run with --cache-dir or clear the cache, or imports resolve to the old path.", about: ["src/session/**", "vitest.config.ts"], links: [], by: { task: "session-store", agent: "a3" }, created: "2026-12-31T13:58:12Z" },
  { id: "01MB60A3", kind: "convention", title: "Map API errors to copy in one place (src/api/errors.ts)", body: "Forms show `messageFor(e)`; never string-match server bodies in components. 401 → 'Wrong email or password'.", about: ["src/login/**", "src/api/**"], links: ["01MB60A4"], by: { task: "login-form", agent: "a2" }, created: "2026-12-31T14:02:40Z" },
  { id: "01MB60A4", kind: "fact", title: "POST /token returns 401 {error: bad_credentials} for both unknown email and bad password", body: "Deliberate: don't reveal which emails exist. Rate limited to a burst of 20 per IP.", about: ["crates/auth/**", "src/api/**"], links: ["01MB60A5"], by: { task: "api-auth", agent: "a4" }, created: "2026-12-31T13:50:03Z" },
  { id: "01MB60A5", kind: "decision", title: "Rate limiting is a per-IP token bucket in the gateway, before auth", body: "Burst 20, refill 1/s; idle buckets swept after 10 min. Applying it before auth keeps a login flood off the argon2 path.", about: ["crates/gateway/**"], links: [], by: { task: "rate-limit", agent: "a4" }, created: "2026-12-31T13:22:51Z" },
  { id: "01MB60A6", kind: "gotcha", title: "Field's error slot needs accessibilityHint, not a sibling Text", body: "Screen readers skip a sibling Text; pass the error as the input's hint so it is read with the field.", about: ["src/ui/Field.tsx"], links: [], by: { task: "ui-field", agent: "a3" }, created: "2026-12-31T12:48:19Z" },
  { id: "01MB60A7", kind: "module", title: "src/i18n: en.json is the source; id.json must have every key (npm run i18n:check)", body: "Keys are dotted paths (login.remember). The check fails CI on missing keys, not on extra ones.", about: ["src/i18n/**"], links: [], by: { task: "i18n-copy", agent: "a6" }, created: "2026-12-31T14:06:30Z" },
  { id: "01MB60A8", kind: "gotcha", title: "GOOGLE_CLIENT_ID is empty in dev: OAuth can't be tested until ops creates the app", body: "oauth-google is blocked on it. Don't stub the redirect; the callback URL must match the console config.", about: ["src/login/oauth/**"], links: [], by: { task: "oauth-google", agent: "a6" }, created: "2026-12-31T13:30:44Z" },
];

const REPORT = {
  since: "2026-12-31T12:00:00Z",
  tasks: [
    { id: "scaffold", title: "App shell and router", agent: "worker-1", commit: "2f8b6d4a91c0e3f7b2d5a8c1e4f7a0b3c6d9e2f5", touched: ["src/app/Root.tsx", "src/app/routes.ts", "src/app/NotFound.tsx"], status: "done" },
    { id: "ui-field", title: "Field component", agent: "worker-2", commit: "77c0e52b8d1f4a7c0e3b6d9f2a5c8e1b4d7f0a3c", touched: ["src/ui/Field.tsx", "src/ui/Field.test.tsx"], status: "done" },
    { id: "rate-limit", title: "Rate limiting", agent: "worker-3", commit: "4b7a0f3c2e5d8a1b4c7e0f3a6d9b2c5e8f1a4d7b", touched: ["crates/gateway/src/limit.rs", "crates/gateway/src/lib.rs"], status: "approval" },
    { id: "api-auth", title: "Auth API", agent: "worker-3", commit: "9e4c2d1f0a3b6c9e2d5f8a1b4c7d0e3f6a9b2c5d", touched: ["crates/auth/src/token.rs", "crates/auth/Cargo.toml", "crates/auth/src/lib.rs"], status: "approval" },
  ],
  agents: [
    { name: "worker-1", tasks: 1, tokens: 182_400 },
    { name: "worker-2", tasks: 1, tokens: 96_100 },
    { name: "worker-3", tasks: 2, tokens: 244_900 },
    { name: "worker-4", tasks: 0, tokens: 412_000 },
  ],
  totals: { tasks: 13, done: 2, approval: 2, running: 2, commits: 4 },
};

/** Extra demo state the MockBackend serves when present. */
export interface MockExtras {
  /** Boards and task details of the projects not currently selected, by project name. */
  boards: Record<string, { board: Board; tasks: Record<string, TaskDetail> }>;
  /** Diffs by task id; "" is the working tree. */
  diffs: Record<string, string>;
  files: Record<string, string>;
  memory: unknown[];
  report: unknown;
  /** Pending permission prompts by pane id. */
  prompts: Record<string, MockPrompt>;
}

/** The demo host's data. */
export function demoData(): MockData {
  const tasks = appTasks();
  const api = apiTasks();
  return {
    machines: [
      { name: "devbox", id: "b7f3c2a1d4e5", ticket: "jgt1demo", mode: "full", added: 1767139200, transport: "iroh", store: "jonggrang", lite_fallback: [] },
      { name: "mac-mini", id: "4e1a9c7d2b03", ticket: "jgt1demo2", mode: "control", added: 1767052800, expires: 1769731200, transport: "lite", store: "app", lite_fallback: ["192.168.1.31:7420"] },
      // An ssh machine (stdio transport); MockBackend.demo() also lists the built-in "This computer".
      { name: "build-server", id: "ssh:me@build.lan", ticket: "me@build.lan", mode: "control", added: 1767225600, expires: null, transport: "ssh", store: "app", lite_fallback: [], kind: "ssh", target: "me@build.lan", session: null },
    ],
    projects: {
      session: "main",
      projects: [
        { name: "app", path: APP, running: true, status: "4 working · 1 needs you", workspace: "w1", session: "main", last_used: 1767189600 },
        { name: "api", path: API, running: true, status: "1 working", workspace: "w3", session: "main", last_used: 1767186000 },
      ],
    },
    board: appBoard(tasks),
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
    workspaces: [
      { id: "w1", number: 1, label: "app", focused: true, tabs: 3, panes: 7, project: "app" },
      { id: "w2", number: 2, label: "ops", focused: false, tabs: 1, panes: 1, project: null },
      { id: "w3", number: 3, label: "api", focused: false, tabs: 1, panes: 1, project: "api" },
    ],
    tabs: [
      { id: "w1:t1", workspace: "w1", label: "team", focused: true, panes: 3 },
      { id: "w1:t2", workspace: "w1", label: "review", focused: false, panes: 3 },
      { id: "w1:t3", workspace: "w1", label: "dev", focused: false, panes: 1 },
      { id: "w2:t1", workspace: "w2", label: "logs", focused: true, panes: 1 },
      { id: "w3:t1", workspace: "w3", label: "team", focused: true, panes: 1 },
    ],
    panes: [
      // team (the v3 mockup): worker-1 on the left, worker-2 over reviewer on the right.
      agentPane("w1:p2", "w1:t1", "worker-1", "worker", "working", "app", true),
      agentPane("w1:p3", "w1:t1", "worker-2", "worker", "blocked"),
      agentPane("w1:p5", "w1:t1", "reviewer", "reviewer", "working"),
      // review: lead on the left, worker-3 over worker-4.
      agentPane("w1:p1", "w1:t2", "lead", "lead", "idle", "app", true),
      agentPane("w1:p4", "w1:t2", "worker-3", "worker", "done"),
      agentPane("w1:p6", "w1:t2", "worker-4", "worker", "error"),
      { id: "w1:p7", workspace: "w1", tab: "w1:t3", title: "npm run dev", cwd: APP, focused: true, kind: "shell", project: "app" },
      { id: "w2:p1", workspace: "w2", tab: "w2:t1", title: "zsh — api", cwd: API, focused: true, kind: "shell", project: null },
      agentPane("w3:p1", "w3:t1", "api-worker", "worker", "working", "api", true),
    ],
    paneText: {
      "w1:p1": sb.leadScrollback(),
      "w1:p2": sb.worker1Scrollback(),
      "w1:p3": sb.worker2Scrollback(),
      "w1:p4": sb.worker3Scrollback(),
      "w1:p5": sb.reviewerScrollback(),
      "w1:p6": sb.worker4Scrollback(),
      "w1:p7": sb.shellBuildScrollback(),
      "w2:p1": sb.shellOpsScrollback(),
      "w3:p1": sb.apiWorkerScrollback(),
    },
    // One action already waiting on the host when the app connects (API_GAPS #19).
    confirms: [{ id: "demo-c1", tool: "pane_send", why: "type into a shell pane", pane: "w1:p7", client: "phone", secs: 3600, at_ms: Date.now() }],
    extras: {
      boards: { api: { board: apiBoard(api), tasks: Object.fromEntries(api.map((t) => [t.id, t])) } },
      diffs: { "": WORKING_DIFF, ...TASK_DIFFS },
      files: FILES,
      memory: MEMORY,
      report: REPORT,
      prompts: {
        "w1:p3": { agent: "worker-2", yes: sb.worker2Allowed, no: sb.worker2Denied },
      },
    },
  };
}

// Scrollback for the demo host (`JG_MOCK=1`): what each pane already shows
// when the app connects, and the chunks that arrive later on a timer
// (see live.ts). Agent panes look like Claude Code / pi sessions; shell panes
// look like zsh running cargo, npm and git.

const lines = (...l: string[]) => l.join("\n") + "\n";

// ------------------------------------------------------------ building blocks

const banner = (name: string, model: string, cwd: string) =>
  lines(
    "╭───────────────────────────────────────────────────╮",
    "│ ✻ Welcome to Claude Code!                         │",
    "│                                                   │",
    `│   /help for help, /status for your current setup  │`,
    "│                                                   │",
    `│   cwd: ${cwd.padEnd(43)}│`,
    "╰───────────────────────────────────────────────────╯",
    "",
    `  ${name} · ${model} · jonggrang worker`,
    "",
  );

const prompt = (text: string) => lines(`> ${text}`, "");

const tool = (call: string, ...result: string[]) =>
  lines(`⏺ ${call}`, ...result.map((r, i) => (i === 0 ? `  ⎿  ${r}` : `     ${r}`)), "");

const say = (...text: string[]) => lines(...text.map((t, i) => (i === 0 ? `⏺ ${t}` : `  ${t}`)), "");

const status = (verb: string, secs: number, tokens: string) =>
  lines(`✻ ${verb}… (${secs}s · ↑ ${tokens} tokens · esc to interrupt)`, "");

const cargoTest = (crate: string, tests: [string, "ok" | "FAILED"][], secs: string) => {
  const failed = tests.filter(([, r]) => r === "FAILED").length;
  return lines(
    `   Compiling ${crate} v0.4.2 (/home/me/code/api/crates/${crate})`,
    `    Finished \`test\` profile [unoptimized + debuginfo] target(s) in ${secs}s`,
    `     Running unittests src/lib.rs (target/debug/deps/${crate}-3f9a1c0e7b2d4a61)`,
    "",
    `running ${tests.length} tests`,
    ...tests.map(([n, r]) => `test ${n} ... ${r}`),
    "",
    `test result: ${failed ? "FAILED" : "ok"}. ${tests.length - failed} passed; ${failed} failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.${tests.length}4s`,
    "",
  );
};

const vitest = (files: [string, number, number][], ms: number) => {
  const passed = files.reduce((n, [, p]) => n + p, 0);
  const failed = files.reduce((n, [, , f]) => n + f, 0);
  return lines(
    "",
    " RUN  v2.1.8 /home/me/code/app",
    "",
    ...files.map(([f, p, fl]) => ` ${fl ? "❯" : "✓"} ${f} (${p + fl} tests${fl ? ` | ${fl} failed` : ""}) ${Math.round(ms / files.length)}ms`),
    "",
    ` Test Files  ${files.filter(([, , f]) => f).length ? `${files.filter(([, , f]) => f).length} failed | ` : ""}${files.filter(([, , f]) => !f).length} passed (${files.length})`,
    `      Tests  ${failed ? `${failed} failed | ` : ""}${passed} passed (${passed + failed})`,
    `   Start at  14:${String(10 + files.length).padStart(2, "0")}:07`,
    `   Duration  ${(ms / 1000).toFixed(2)}s (transform 212ms, setup 0ms, collect 1.31s, tests ${ms}ms)`,
    "",
  );
};

// ------------------------------------------------------------ lead

export function leadScrollback(): string {
  return (
    banner("lead", "claude-opus-5-5", "/home/me/code/app") +
    prompt("Plan the auth milestone: login form, session store, token API, rate limiting, docs.") +
    status("Thinking", 6, "1.2k") +
    tool("Read(docs/plan/auth.md)", "Read 142 lines") +
    tool("Bash(jonggrang task list)", "id              status    assignee   deps", "login-form      running   worker-1   -", "api-auth        approval  worker-3   -", "… +9 lines (ctrl+r to expand)") +
    say(
      "The milestone splits cleanly along the module boundaries. I'll queue it as",
      "nine tasks with disjoint leases so four workers can run at once:",
      "",
      "1. **login-form** (src/login/**) — the form, validation, error states",
      "2. **session-store** (src/session/**) — persisted session + refresh",
      "3. **api-auth** (crates/auth/**) — token endpoint, argon2 hashes",
      "4. **rate-limit** (crates/gateway/**) — token bucket per IP",
      "5. **docs-auth** — waits on 1-3",
      "6. **i18n-login** — waits on login-form",
    ) +
    tool('jonggrang - task_add (MCP)(id: "session-store", title: "Session store", paths: ["src/session/**"])', "Added task session-store (queued)") +
    tool('jonggrang - task_add (MCP)(id: "rate-limit", title: "Rate limiting", paths: ["crates/gateway/**"])', "Added task rate-limit (queued)") +
    tool('jonggrang - task_add (MCP)(id: "docs-auth", title: "Auth docs", deps: ["login-form","api-auth","session-store"])', "Added task docs-auth (queued, waits on 3 tasks)") +
    tool('jonggrang - task_add (MCP)(id: "i18n-login", title: "Translate login", deps: ["login-form"])', "Added task i18n-login (queued, waits on login-form)") +
    tool('jonggrang - agent_add (MCP)(role: "reviewer", harness: "claude")', 'Started reviewer (a5) in pane w1:p5') +
    lines("[jonggrang] board update: worker-1 claimed login-form", "[jonggrang] board update: worker-2 claimed session-store", "[jonggrang] board update: worker-3 claimed api-auth", "") +
    say("Four tasks are running. I'll watch the board and re-plan when one finishes.") +
    lines("[jonggrang] board update: worker-4 is blocked on oauth-google: needs a client id", "") +
    tool('jonggrang - link_send (MCP)(to: "worker-4", message: "Park oauth-google; the client id comes next week.")', "Sent to worker-4") +
    lines("[jonggrang] board update: worker-3 finished api-auth (gate passed) → approval", "[jonggrang] board update: reviewer claimed rate-limit for review", "") +
    say(
      "api-auth passed its gate and waits for approval. rate-limit is with the",
      "reviewer. Nothing for me to do until a reviewer verdict or a new block.",
    ) +
    lines("", "> ")
  );
}

export const leadChunks: string[] = [
  lines("[jonggrang] board update: reviewer approved rate-limit", "") +
    status("Thinking", 3, "640") +
    tool("Bash(jonggrang task list --status queued)", "docs-auth       queued   waits on login-form, session-store", "i18n-login      queued   waits on login-form") +
    say("rate-limit is done. docs-auth and i18n-login still wait on login-form.") +
    lines("> "),
  lines("[jonggrang] board update: worker-1 checkpoint on login-form: 3/4 fields done", "") +
    say("worker-1 is close. I'll let i18n-login start as soon as it lands.") +
    lines("> "),
  lines("[Link: 1 message(s) received]", "", 'From "worker-2":', "session-store needs `rm -rf target/` to clear a stale build; waiting on the human to allow it.", "") +
    say("Noted — worker-2 is waiting on a permission prompt, not on me.") +
    lines("> "),
];

// ------------------------------------------------------------ worker-1 (login form)

export function worker1Scrollback(): string {
  return (
    banner("worker-1", "claude-sonnet-5-5", "/home/me/code/app") +
    prompt("You are worker-1. Call task_next and do the task.") +
    tool("jonggrang - task_next (MCP)", "Claimed task login-form.", 'Leased: src/login/**, src/ui/Field.tsx', "Gate: cd app && npm test -- src/login") +
    tool("Read(src/login/index.tsx)", "Read 38 lines") +
    tool("Read(src/ui/Field.tsx)", "Read 91 lines") +
    tool("Search(pattern: \"useSession\", path: \"src\")", "Found 4 files", "src/session/store.ts", "src/session/useSession.ts", "src/app/Root.tsx", "src/login/index.tsx") +
    say("I'll split the form into Email/Password fields with inline validation, then wire submit to the auth API.") +
    tool(
      "Write(src/login/Form.tsx)",
      "Wrote 84 lines to src/login/Form.tsx",
      'import { signal } from "nsh";',
      'import { Field } from "../ui/Field";',
      'import { login } from "../api/auth";',
      "",
      "export function LoginForm() {",
      '  const email = signal("");',
      '  const password = signal("");',
      "  const error = signal<string | null>(null);",
      "… +76 lines (ctrl+r to expand)",
    ) +
    tool(
      "Update(src/login/validate.ts)",
      "Updated src/login/validate.ts with 14 additions and 2 removals",
      "   1   export function validateEmail(v: string): string | null {",
      "   2 -   return v.includes(\"@\") ? null : \"invalid\";",
      "   2 +   if (!v.trim()) return \"Enter your email\";",
      "   3 +   if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(v)) return \"That doesn't look like an email\";",
      "   4 +   return null;",
      "   5     }",
    ) +
    tool("Bash(npm test -- src/login)", "") +
    vitest([["src/login/validate.test.ts", 9, 0], ["src/login/Form.test.tsx", 5, 2]], 1840) +
    lines(
      " FAIL  src/login/Form.test.tsx > LoginForm > shows the server error",
      "AssertionError: expected 'Something went wrong' to be 'Wrong email or password'",
      " ❯ src/login/Form.test.tsx:48:41",
      "     46|     await app.press('id:login-submit');",
      "     47|     await app.waitFor('id:login-error');",
      "     48|     expect(app.text('id:login-error')).toBe('Wrong email or password');",
      "       |                                         ^",
      "     49|   });",
      "",
    ) +
    say("The API returns 401 with `{\"error\":\"bad_credentials\"}` and the form only maps 400. Fixing the mapping.") +
    tool(
      "Update(src/login/Form.tsx)",
      "Updated src/login/Form.tsx with 3 additions and 1 removal",
      "  61       } catch (e) {",
      "  62 -       error.set(\"Something went wrong\");",
      "  62 +       error.set(e instanceof ApiError && e.status === 401",
      "  63 +         ? \"Wrong email or password\"",
      "  64 +         : \"Something went wrong\");",
      "  65       }",
    ) +
    tool("Bash(npm test -- src/login)", "") +
    vitest([["src/login/validate.test.ts", 9, 0], ["src/login/Form.test.tsx", 7, 0]], 1610) +
    status("Working", 41, "8.9k")
  );
}

export const worker1Chunks: string[] = [
  tool("Read(src/login/Form.tsx)", "Read 86 lines"),
  say("Adding the remember-me checkbox and the forgot-password link next."),
  tool(
    "Update(src/login/Form.tsx)",
    "Updated src/login/Form.tsx with 9 additions",
    "  72 +       <Checkbox testID=\"login-remember\" checked={remember()}",
    "  73 +         onChange={remember.set} label=\"Keep me signed in\" />",
    "  74 +       <Link testID=\"login-forgot\" href=\"/forgot\">Forgot password?</Link>",
  ),
  tool("Bash(npm test -- src/login)", "") + vitest([["src/login/validate.test.ts", 9, 0], ["src/login/Form.test.tsx", 9, 0]], 1720),
  status("Working", 63, "11.4k"),
  tool("Bash(npx tsc --noEmit)", "(no output)"),
  tool("jonggrang - task_note (MCP)(text: \"form, validation, errors, remember-me done; a11y labels left\")", "Noted."),
  say("Now the accessibility pass: labels, focus order and the error live region."),
  tool(
    "Update(src/ui/Field.tsx)",
    "Updated src/ui/Field.tsx with 4 additions and 1 removal",
    "  22 -   <TextInput value={props.value} />",
    "  22 +   <TextInput value={props.value} accessibilityLabel={props.label}",
    "  23 +     accessibilityHint={props.error ?? undefined} />",
  ),
  status("Working", 88, "14.0k"),
];

// ------------------------------------------------------------ worker-2 (session store; needs you)

export const WORKER2_PROMPT = lines(
  "╭──────────────────────────────────────────────────────────────────╮",
  "│ Bash command                                                     │",
  "│                                                                  │",
  "│   rm -rf target/ node_modules/.cache                             │",
  "│   Clear the stale build cache before re-running the session tests│",
  "│                                                                  │",
  "│ Do you want to proceed?                                          │",
  "│ ❯ 1. Yes                                                         │",
  "│   2. Yes, and don't ask again for rm commands in this project    │",
  "│   3. No, and tell Claude what to do differently (esc)            │",
  "╰──────────────────────────────────────────────────────────────────╯",
  "Allow Bash(rm -rf target/ node_modules/.cache)? (y/n)",
);

export function worker2Scrollback(): string {
  return (
    banner("worker-2", "claude-sonnet-5-5", "/home/me/code/app") +
    prompt("You are worker-2. Call task_next and do the task.") +
    tool("jonggrang - task_next (MCP)", "Claimed task session-store.", "Leased: src/session/**", "Gate: cd app && npm test -- src/session") +
    tool("Read(src/session/store.ts)", "Read 120 lines") +
    tool("Read(src/session/refresh.ts)", "Read 47 lines") +
    say(
      "The store keeps the token in memory only, so a reload logs the user out.",
      "I'll persist it with the platform keychain and refresh 60s before expiry.",
    ) +
    tool(
      "Update(src/session/store.ts)",
      "Updated src/session/store.ts with 31 additions and 8 removals",
      "   9 - let token: string | null = null;",
      "   9 + const token = persisted<string | null>(\"session.token\", null, keychain);",
      "  10 + const expires = persisted<number>(\"session.expires\", 0, keychain);",
      "… +36 lines (ctrl+r to expand)",
    ) +
    tool(
      "Write(src/session/refresh.test.ts)",
      "Wrote 58 lines to src/session/refresh.test.ts",
      'import { expect, test, vi } from "vitest";',
      'import { scheduleRefresh } from "./refresh";',
      "… +55 lines (ctrl+r to expand)",
    ) +
    tool("Bash(npm test -- src/session)", "") +
    lines(
      "",
      " RUN  v2.1.8 /home/me/code/app",
      "",
      " ❯ src/session/refresh.test.ts (6 tests | 6 failed) 12ms",
      "   × schedules a refresh 60s before expiry",
      "   × retries with backoff",
      "   × …",
      "",
      "Error: Cannot find module '/home/me/code/app/node_modules/.cache/vitest/session-keychain.mjs'",
      " ❯ node_modules/vitest/dist/chunks/runtime.js:1104:13",
      "",
      " Test Files  1 failed (1)",
      "      Tests  6 failed (6)",
      "",
    ) +
    say("The vitest cache points at a module from before the rename. Clearing the build cache.") +
    lines("⏺ Bash(rm -rf target/ node_modules/.cache)", "") +
    WORKER2_PROMPT
  );
}

export const worker2Allowed =
  lines("  ⎿  (no output)", "") +
  tool("Bash(npm test -- src/session)", "") +
  vitest([["src/session/refresh.test.ts", 6, 0], ["src/session/store.test.ts", 11, 0]], 2210) +
  say("All session tests pass. Running the gate before task_done.") +
  status("Working", 12, "2.1k");

export const worker2Denied =
  lines("  ⎿  User rejected the command", "") +
  say("Understood — I won't delete the cache. I'll point vitest at a fresh cache dir instead.") +
  tool("Bash(npm test -- src/session --cache-dir=/tmp/vitest-session)", "") +
  vitest([["src/session/refresh.test.ts", 6, 0], ["src/session/store.test.ts", 11, 0]], 2480) +
  status("Working", 9, "1.8k");

export const worker2Chunks: string[] = [
  tool("Bash(npm run lint -- src/session)", "✔ No problems found"),
  tool("Read(src/session/useSession.ts)", "Read 33 lines"),
  say("Exposing `expiresIn()` from useSession so the header can show a countdown."),
  status("Working", 34, "5.5k"),
];

// ------------------------------------------------------------ worker-3 (api-auth; done)

export function worker3Scrollback(): string {
  return (
    banner("worker-3", "claude-sonnet-5-5", "/home/me/code/api") +
    prompt("You are worker-3. Call task_next and do the task.") +
    tool("jonggrang - task_next (MCP)", "Claimed task api-auth.", "Leased: crates/auth/**", "Gate: cargo test -p auth") +
    tool("Read(crates/auth/src/lib.rs)", "Read 212 lines") +
    tool("Read(crates/auth/Cargo.toml)", "Read 24 lines") +
    say("Adding POST /token: verify the argon2 hash, mint a 15 min JWT and a refresh token.") +
    tool(
      "Update(crates/auth/src/token.rs)",
      "Updated crates/auth/src/token.rs with 46 additions and 3 removals",
      "  18 + pub async fn issue(db: &Db, req: TokenRequest) -> Result<TokenPair, AuthError> {",
      "  19 +     let user = db.user_by_email(&req.email).await?.ok_or(AuthError::BadCredentials)?;",
      "  20 +     verify_password(&req.password, &user.hash)?;",
      "  21 +     Ok(TokenPair::mint(&user, Duration::from_secs(15 * 60))?)",
      "  22 + }",
      "… +41 lines (ctrl+r to expand)",
    ) +
    tool("Bash(cargo test -p auth)", "") +
    lines(
      "   Compiling auth v0.4.2 (/home/me/code/api/crates/auth)",
      "error[E0599]: no method named `ok_or` found for enum `Result` in the current scope",
      "  --> crates/auth/src/token.rs:19:51",
      "   |",
      "19 |     let user = db.user_by_email(&req.email).await?.ok_or(AuthError::BadCredentials)?;",
      "   |                                                   ^^^^^ method not found in `Result<User, DbError>`",
      "   |",
      "help: `user_by_email` returns `Result<User, DbError>`; map the not-found case instead",
      "",
      "error: could not compile `auth` (lib) due to 1 previous error",
      "",
    ) +
    tool(
      "Update(crates/auth/src/token.rs)",
      "Updated crates/auth/src/token.rs with 4 additions and 1 removal",
      "  19 -     let user = db.user_by_email(&req.email).await?.ok_or(AuthError::BadCredentials)?;",
      "  19 +     let user = match db.user_by_email(&req.email).await {",
      "  20 +         Err(DbError::NotFound) => return Err(AuthError::BadCredentials),",
      "  21 +         r => r?,",
      "  22 +     };",
    ) +
    tool("Bash(cargo test -p auth)", "") +
    cargoTest(
      "auth",
      [
        ["token::tests::issues_a_pair_for_good_credentials", "ok"],
        ["token::tests::rejects_a_bad_password", "ok"],
        ["token::tests::rejects_an_unknown_email", "ok"],
        ["token::tests::access_token_expires_in_15_minutes", "ok"],
        ["hash::tests::argon2_roundtrip", "ok"],
        ["hash::tests::rejects_a_truncated_hash", "ok"],
        ["refresh::tests::rotates_the_refresh_token", "ok"],
      ],
      "14.82",
    ) +
    tool("Bash(cargo clippy -p auth -- -D warnings)", "    Checking auth v0.4.2", "    Finished `dev` profile [unoptimized + debuginfo] target(s) in 3.10s") +
    tool(
      "jonggrang - task_done (MCP)(commit: {what: \"POST /token with argon2 + JWT pair\"})",
      "Gate passed: cargo test -p auth",
      "Committed 9e4c2d1 api-auth: Auth API",
      "Task api-auth is waiting for approval (reviewer lane: code).",
    ) +
    say("Done: api-auth passed its gate and is waiting for review.") +
    lines("> ")
  );
}

// ------------------------------------------------------------ worker-4 (pi; error)

export function worker4Scrollback(): string {
  return (
    lines("pi v0.31.0 · model gpt-5.5-codex · /home/me/code/app", "") +
    lines("» You are worker-4. Call jg_task_next and do the task.", "") +
    lines("● jg_task_next", "  Claimed task oauth-google. Leased: src/login/oauth/**", "") +
    lines("● read src/login/oauth/google.ts (64 lines)", "") +
    lines("● bash  grep -rn GOOGLE_CLIENT_ID .env.example src", "  .env.example:7:GOOGLE_CLIENT_ID=", "") +
    lines(
      "The client id is empty in .env.example and there is no value in the config.",
      "I can't test the redirect without it.",
      "",
    ) +
    lines("● jg_task_block  reason: \"needs GOOGLE_CLIENT_ID for the dev OAuth app\"", "  Task oauth-google is blocked; leases released.", "") +
    lines("● jg_task_next", "  Claimed task i18n-copy.", "") +
    lines("● read src/i18n/en.json (318 lines)", "● read src/i18n/id.json (301 lines)", "") +
    lines(
      "● bash  npm run i18n:check",
      "  > app@0.1.0 i18n:check",
      "  > node scripts/i18n-check.mjs",
      "",
      "  missing in id.json (17):",
      ...[
        "login.title", "login.email", "login.password", "login.submit", "login.remember", "login.forgot",
        "login.error.bad_credentials", "login.error.network", "login.error.rate_limited", "session.expired",
        "session.refreshing", "session.signed_out", "password.reset.title", "password.reset.sent",
        "password.reset.new", "oauth.google", "oauth.cancelled",
      ].map((k) => `    - ${k}`),
      "",
    ) +
    lines("● edit src/i18n/id.json (+17 -0)", "  + \"login.title\": \"Masuk\",", "  + \"login.remember\": \"Biarkan saya tetap masuk\",", "  + \"login.forgot\": \"Lupa kata sandi?\",", "  + \"session.expired\": \"Sesi Anda telah berakhir\",", "  … +13 lines", "") +
    lines("● bash  npm run i18n:check", "  ✔ id.json has every key of en.json (318/318)", "") +
    lines("● jg_task_note  \"17 keys added; plural forms for session.* left\"", "  Noted.", "") +
    lines("● read src/i18n/plural.ts (52 lines)", "● read node_modules/intl-messageformat/README.md (1,204 lines)", "") +
    lines(
      "✖ error: context window exhausted (412k/400k tokens)",
      "  The session can't continue. Restart the agent to resume from the task note.",
      "",
      "[process exited with code 1]",
      "",
    )
  );
}

// ------------------------------------------------------------ reviewer

export function reviewerScrollback(): string {
  return (
    banner("reviewer", "claude-opus-5-5", "/home/me/code/api") +
    prompt("You are the reviewer. Call review_next.") +
    tool("jonggrang - review_next (MCP)", "Reviewing rate-limit (lane: code) by worker-3.", "See the change: jonggrang diff rate-limit") +
    tool("Bash(jonggrang diff rate-limit)", "crates/gateway/src/limit.rs | 88 +++++++++++++", "crates/gateway/src/lib.rs   |  6 +-", "2 files changed, 91 insertions(+), 3 deletions(-)") +
    lines(
      "diff --git a/crates/gateway/src/limit.rs b/crates/gateway/src/limit.rs",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/crates/gateway/src/limit.rs",
      "@@ -0,0 +1,88 @@",
      "+use std::collections::HashMap;",
      "+use std::net::IpAddr;",
      "+use std::time::{Duration, Instant};",
      "+",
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
      "+        let refill = now.duration_since(*last).as_secs_f64() * self.rate;",
      "+        *tokens = (*tokens + refill).min(self.burst);",
      "+        *last = now;",
      "+        if *tokens >= 1.0 { *tokens -= 1.0; true } else { false }",
      "+    }",
      "+}",
      "",
    ) +
    say(
      "The bucket logic is right, but `buckets` grows without bound: one entry per",
      "IP forever. Checking whether there's an eviction path elsewhere.",
    ) +
    tool("Search(pattern: \"buckets\\.(retain|remove)\", path: \"crates/gateway\")", "Found 1 file", "crates/gateway/src/limit.rs:71:        self.buckets.retain(|_, (_, t)| now.duration_since(*t) < IDLE);") +
    say("There is: `sweep()` drops buckets idle for 10 minutes, called from the gateway tick. Running the tests.") +
    tool("Bash(cargo test -p gateway limit)", "") +
    cargoTest(
      "gateway",
      [
        ["limit::tests::allows_a_burst", "ok"],
        ["limit::tests::refills_over_time", "ok"],
        ["limit::tests::blocks_past_the_burst", "ok"],
        ["limit::tests::sweep_drops_idle_buckets", "ok"],
      ],
      "6.04",
    ) +
    status("Reviewing", 52, "7.3k")
  );
}

export const reviewerChunks: string[] = [
  tool("Read(crates/gateway/src/lib.rs)", "Read 140 lines"),
  say("The limiter is applied before auth, so a login flood can't exhaust the token endpoint. Good."),
  tool("Bash(cargo clippy -p gateway -- -D warnings)", "    Checking gateway v0.4.2", "    Finished `dev` profile [unoptimized + debuginfo] target(s) in 2.71s"),
  status("Reviewing", 70, "9.0k"),
];

// ------------------------------------------------------------ shells

export function shellBuildScrollback(): string {
  return (
    lines(
      "me@devbox ~/code/app (main) $ npm test",
      "",
      "> app@0.1.0 test",
      "> vitest run",
      "",
      " RUN  v2.1.8 /home/me/code/app",
      "",
      " ✓ src/app/routes.test.ts (4 tests) 6ms",
      " ✓ src/ui/Field.test.tsx (6 tests) 41ms",
      " ✓ src/ui/Button.test.tsx (3 tests) 18ms",
      " ✓ src/login/validate.test.ts (9 tests) 4ms",
      " ✓ src/login/Form.test.tsx (7 tests) 212ms",
      " ❯ src/session/refresh.test.ts (6 tests | 6 failed) 12ms",
      " ✓ src/session/store.test.ts (11 tests) 33ms",
      " ✓ src/api/auth.test.ts (5 tests) 9ms",
      "",
      " Test Files  1 failed | 7 passed (8)",
      "      Tests  6 failed | 45 passed (51)",
      "   Start at  13:58:40",
      "   Duration  2.94s",
      "",
    ) +
    lines(
      "me@devbox ~/code/app (main) $ git log --oneline -8",
      "9e4c2d1 (HEAD -> main) api-auth: Auth API",
      "4b7a0f3 rate-limit: Rate limiting",
      "a1d93e8 login-form: checkpoint (form + validation)",
      "77c0e52 ui-field: Field component with error slot",
      "2f8b6d4 scaffold: app shell and router",
      "e03a9c1 session: in-memory store",
      "c6610f2 ci: run npm test and cargo test",
      "0b41d7e initial commit",
      "me@devbox ~/code/app (main) $ git status --short",
      " M src/login/Form.tsx",
      " M src/login/validate.ts",
      " M src/session/store.ts",
      "?? src/login/Form.test.tsx",
      "?? src/session/refresh.test.ts",
      "me@devbox ~/code/app (main) $ npm run dev",
      "",
      "> app@0.1.0 dev",
      "> vite --host",
      "",
      "",
      "  VITE v6.0.7  ready in 412 ms",
      "",
      "  ➜  Local:   http://localhost:5173/",
      "  ➜  Network: http://192.168.1.20:5173/",
      "  ➜  press h + enter to show help",
      "14:02:11 [vite] page reload src/login/Form.tsx",
      "14:02:44 [vite] hmr update /src/login/Form.tsx, /src/login/validate.ts",
      "14:03:09 [vite] hmr update /src/ui/Field.tsx",
      "14:05:31 [vite] hmr update /src/session/store.ts",
      "14:05:31 [vite] (client) ✘ [ERROR] No matching export in \"src/session/keychain.ts\" for import \"keychain\"",
      "",
      "    src/session/store.ts:3:9:",
      "      3 │ import { keychain } from \"./keychain\";",
      "        ╵          ~~~~~~~~",
      "",
      "14:06:02 [vite] hmr update /src/session/store.ts",
      "14:07:18 [vite] hmr update /src/login/Form.tsx",
      "14:09:40 [vite] hmr update /src/login/Form.tsx",
    )
  );
}

let hmr = 0;
export function shellBuildChunk(): string {
  hmr += 1;
  const files = ["/src/login/Form.tsx", "/src/session/store.ts", "/src/ui/Field.tsx", "/src/login/validate.ts", "/src/session/useSession.ts"];
  const m = 10 + Math.floor(hmr / 3);
  const s = String((hmr * 17) % 60).padStart(2, "0");
  return lines(`14:${String(m).padStart(2, "0")}:${s} [vite] hmr update ${files[hmr % files.length]}`);
}

export function shellOpsScrollback(): string {
  return cargoTest(
      "auth",
      [
        ["token::tests::issues_a_pair_for_good_credentials", "ok"],
        ["token::tests::rejects_a_bad_password", "ok"],
        ["token::tests::rejects_an_unknown_email", "ok"],
        ["hash::tests::argon2_roundtrip", "ok"],
        ["refresh::tests::rotates_the_refresh_token", "ok"],
      ],
      "11.20",
    ) + cargoTest(
      "gateway",
      [
        ["limit::tests::allows_a_burst", "ok"],
        ["limit::tests::refills_over_time", "ok"],
        ["limit::tests::blocks_past_the_burst", "ok"],
        ["limit::tests::sweep_drops_idle_buckets", "ok"],
        ["router::tests::health_is_public", "ok"],
      ],
      "4.87",
    ) + lines(
    "me@devbox ~/code/api (main) $ cargo build --release",
    "   Compiling proc-macro2 v1.0.92",
    "   Compiling unicode-ident v1.0.14",
    "   Compiling libc v0.2.169",
    "   Compiling serde v1.0.217",
    "   Compiling tokio v1.43.0",
    "   Compiling argon2 v0.5.3",
    "   Compiling jsonwebtoken v9.3.0",
    "   Compiling axum v0.8.1",
    "   Compiling auth v0.4.2 (/home/me/code/api/crates/auth)",
    "   Compiling gateway v0.4.2 (/home/me/code/api/crates/gateway)",
    "   Compiling api v0.4.2 (/home/me/code/api)",
    "    Finished `release` profile [optimized] target(s) in 1m 12s",
    "me@devbox ~/code/api (main) $ ./target/release/api --port 8080 &",
    "[1] 48213",
    "2026-12-31T14:01:02.114Z  INFO api: listening on 0.0.0.0:8080",
    "me@devbox ~/code/api (main) $ curl -s -X POST localhost:8080/token -d '{\"email\":\"a@b.co\",\"password\":\"x\"}' | jq",
    "{",
    '  "error": "bad_credentials"',
    "}",
    "2026-12-31T14:01:09.551Z  WARN auth::token: bad credentials email=a@b.co",
    "me@devbox ~/code/api (main) $ for i in $(seq 1 30); do curl -s -o /dev/null -w '%{http_code} ' localhost:8080/token; done; echo",
    "400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 400 429 429 429 429 429 429 429 429 429 429",
    "2026-12-31T14:01:22.003Z  WARN gateway::limit: rate limited ip=127.0.0.1",
    "me@devbox ~/code/api (main) $ git push origin main",
    "Enumerating objects: 23, done.",
    "Counting objects: 100% (23/23), done.",
    "Delta compression using up to 16 threads",
    "Compressing objects: 100% (12/12), done.",
    "Writing objects: 100% (14/14), 3.91 KiB | 3.91 MiB/s, done.",
    "Total 14 (delta 7), reused 0 (delta 0), pack-reused 0",
    "To github.com:me/api.git",
    "   4b7a0f3..9e4c2d1  main -> main",
    "me@devbox ~/code/api (main) $ tail -f logs/api.log",
    "2026-12-31T14:02:40.818Z  INFO api: GET /health 200 0.2ms",
    "2026-12-31T14:03:10.820Z  INFO api: GET /health 200 0.1ms",
  );
}

let logN = 0;
export function shellOpsChunk(): string {
  logN += 1;
  const routes = [
    "GET /health 200 0.1ms",
    "POST /token 200 41.7ms",
    "POST /token 401 38.2ms",
    "POST /token/refresh 200 3.4ms",
    "GET /me 200 1.9ms",
  ];
  const sec = String((logN * 13) % 60).padStart(2, "0");
  const level = logN % 7 === 0 ? "WARN" : "INFO";
  const msg = logN % 7 === 0 ? "gateway::limit: rate limited ip=10.0.4.17" : `api: ${routes[logN % routes.length]}`;
  return lines(`2026-12-31T14:${String(4 + Math.floor(logN / 4)).padStart(2, "0")}:${sec}.${String(100 + logN * 37).slice(-3)}Z  ${level} ${msg}`);
}

// ------------------------------------------------------------ second project (api, on mac-mini)

export function apiWorkerScrollback(): string {
  return (
    banner("api-worker", "claude-sonnet-5-5", "/Users/me/code/api") +
    prompt("You are api-worker. Call task_next and do the task.") +
    tool("jonggrang - task_next (MCP)", "Claimed task db-migrate.", "Leased: migrations/**", "Gate: sqlx migrate run") +
    tool("Read(migrations/0001_init.sql)", "Read 12 lines") +
    tool(
      "Write(migrations/0002_users.sql)",
      "Wrote 9 lines to migrations/0002_users.sql",
      "CREATE TABLE users (",
      "  id         BIGSERIAL PRIMARY KEY,",
      "  email      TEXT NOT NULL UNIQUE,",
      "  hash       TEXT NOT NULL,",
      "  created    TIMESTAMPTZ NOT NULL DEFAULT now()",
      ");",
      "CREATE INDEX users_email_lower ON users (lower(email));",
    ) +
    tool("Bash(sqlx migrate run)", "Applied 1/migrate init (4.112ms)", "Applied 2/migrate users (7.940ms)") +
    tool("jonggrang - task_done (MCP)", "Gate passed: sqlx migrate run", "Committed 5d1e0b7 db-migrate: Users table migration") +
    tool("jonggrang - task_next (MCP)", "Claimed task openapi.", "Leased: docs/openapi.yaml", "Gate: npx @redocly/cli lint docs/openapi.yaml") +
    tool("Read(docs/openapi.yaml)", "Read 402 lines") +
    say("Documenting POST /token and POST /token/refresh with their error bodies.") +
    tool("Update(docs/openapi.yaml)", "Updated docs/openapi.yaml with 58 additions") +
    tool("Bash(npx @redocly/cli lint docs/openapi.yaml)", "validating docs/openapi.yaml...", "docs/openapi.yaml: validated in 92ms", "", "Woohoo! Your API description is valid. 🎉") +
    status("Working", 22, "3.0k")
  );
}

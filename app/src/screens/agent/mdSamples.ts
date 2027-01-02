// Agent markdown samples shaped after real replies (md.entry.tsx, markdown.test.tsx): the user's
// screenshot table, a Claude summary, a Pi status table, a table wider than the Conversation.

export const SHOT_TABLE = [
  "Semua endpoint sudah dites:",
  "",
  "| Endpoint | Hasil |",
  "|---|---|",
  '| `/add` | `{"result": 5}` ✓ |',
  '| `/sub?a=&b=` | `{"error": "missing a or b"}` (400) ✓ |',
  "| `/div` dengan `b=0` | **400**, bukan 500 ✓ |",
  "| `a | b` di dalam kode | pipa tetap di satu sel |",
  "| escaped \\| pipe | ok |",
].join("\n");

export const CLAUDE_REPLY = [
  "## Summary",
  "",
  "I fixed the login redirect and added tests. See [the PR](https://github.com/example/app/pull/42) for details.",
  "",
  "- [x] Fix `redirectTo` when the session expired",
  "- [x] Add `login.test.ts`",
  "- [ ] Update the docs",
  "  - README: the `--port` flag",
  "  - CHANGELOG",
  "",
  "> Note: the old `/auth/callback` route is ~~kept~~ removed.",
  "",
  "---",
  "",
  "| File | Change | Lines |",
  "|:-----|:------:|------:|",
  "| `src/auth/login.ts` | redirect after refresh, keeps the `?next=` query string through the whole OAuth round trip so a user lands where they started | +24 −6 |",
  "| `src/auth/login.test.ts` | new | +88 |",
  "",
  "```ts",
  "expect(redirectTo(session)).toBe(\"/dashboard\");",
  "```",
].join("\n");

export const PI_REPLY = [
  "Status of the three services:",
  "",
  "Service | Port | State",
  "--- | --- | ---",
  "api | 8080 | **up**",
  "worker | — | ~~down~~ restarting",
  "web | 3000",
].join("\n");

/** A table too wide for the Conversation: it scrolls sideways. */
export const WIDE_TABLE = [
  "| " + Array.from({ length: 9 }, (_, i) => `Column ${i + 1}`).join(" | ") + " |",
  "|" + "---|".repeat(9),
  "| " + Array.from({ length: 9 }, (_, i) => `\`value-${i + 1}-with-a-long-name\``).join(" | ") + " |",
].join("\n");

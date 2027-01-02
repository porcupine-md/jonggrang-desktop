// Pane text shaped like Claude Code's screen on a 120-column host terminal:
// a rounded box, tool results (⏺ / ⎿), a braille spinner, the ✻ status line
// and the ⏵⏵ mode line. Lines are wider than a phone, and several glyphs are
// missing from JetBrains Mono (they come from the Noto Sans Symbols fallbacks).
// Shared by panes.entry.tsx (ctl-claude) and panes.test.tsx.
const W = 120;
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - [...s].length));
const box = (lines: string[]) => [
  `╭${"─".repeat(W - 2)}╮`,
  ...lines.map((l) => `│ ${pad(l, W - 4)} │`),
  `╰${"─".repeat(W - 2)}╯`,
];

export const CLAUDE_COLS = W;

export const CLAUDE_TEXT = [
  ...box(["✻ Welcome to Claude Code!", "", "  /help for help, /status for your current setup", "", "  cwd: /home/dev/projects/jonggrang-desktop/app"]),
  "",
  "> run the panes tests and fix what fails",
  "",
  "⏺ Bash(cd app && nsh check && nsh test src/screens/panes/panes.test.tsx)",
  "  ⎿  ✔ terminal input: keys immediately, text batched, pastes as text",
  "     ✔ model: pane and task resolution",
  "     ✘ phone: live pane, key bar, compose sheet, swipe and pane map",
  "",
  "⠋ Thinking… ✳ ✢ ✽ ◐ (12s · ↓ 1.2k tokens · esc to interrupt)",
  "",
  ...box(["> "]),
  pad("  ⏵⏵ bypass permissions on (shift+tab to cycle)", W - 36) + "Context left until auto-compact: 42%",
  "",
].join("\n");

/** Claude Code's permission menu at the end of the pane (paneConfirm, the needs-you sheet). */
export const CLAUDE_MENU = [
  "● Bash(rm -rf target/ node_modules/.cache)",
  "╭──────────────────────────────────────────────────╮",
  "│ Bash command                                     │",
  "│   rm -rf target/ node_modules/.cache             │",
  "│   Clear the stale build cache before re-running  │",
  "│                                                  │",
  "│ Do you want to proceed?                          │",
  "│ ❯ 1. Yes                                         │",
  "│   2. Yes, and don't ask again for rm commands    │",
  "│   3. No, and tell Claude what to do differently  │",
  "╰──────────────────────────────────────────────────╯",
  "",
].join("\n");

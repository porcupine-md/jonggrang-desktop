# v4 real-host check: the desktop app against the local jonggrang (no JG_MOCK)

How: `Xvfb :145 -screen 0 1440x900x24`, then `GDK_BACKEND=x11 nsh run --port 8945` in `app/`. Clicks went
through `xdotool` and captures through `import -window root`. The host was jonggrang 0.49.0 on this
computer ("Use this computer"), with the project jonggrang-desktop: 102 tasks, the lead, the reviewer
and worker-5 live, and five workers gone. I typed into no agent pane; every shot only views.
On the First run, ⏎ does nothing under Xvfb (no window manager gives keyboard focus), so I clicked
Open app. The update pill in 02/03 comes from the dev host's hot reload, not from the app.

## Bugs found and fixed in this task

| # | Bug on the real host | Fix |
|---|---|---|
| 1 | Sidebar: workers that had left showed **Working · now** | `paneOfAgent` matched panes by name only and borrowed another project's `worker-1`/`worker-2` pane. A gone agent now never gets a pane. |
| 2 | Sidebar listed 8 agents (5 of them gone); Agents count 8 | New `store.liveAgentViews()` (no `gone`) feeds the sidebar, ⌘-number order and the palette. `agentViews` keeps gone agents so board cards still show a past assignee's harness avatar. The project counts use `liveAgents`. |
| 3 | Opening any agent: an error toast the **height of the window** (`Not found: candi pane.mark_seen: … unknown variant … expected one of` plus about 150 method names) | The host's candi is older than jonggrang 0.49 expects. `store.markSeen` is best effort now: it shows no toast and stops calling after the first refusal. Error toasts are clipped to 240 characters (`clipToast`). |
| 4 | Drawer **Changes: "No changes."** for every task; the rail's diff files and the Files diffs were empty too | The operator's `diff` answers JSON `{"commit","diff"}`, not patch text. `backend.diff` unwraps it (`diffText`). |
| 5 | Drawer **Memory learned: "Nothing recorded"** | `memory_search` hits are `[{node:{…}}]`; `memoryNotes` unwraps `node`. |
| 6 | Composer meter read **"135364k / 309429k"** | It used `usage.tokens`, the running total. It now uses `context_tokens`. The SDK snapshot doesn't pass that field through, so the meter shows `context_used` as a percentage (44%), which is right. |
| 7 | Board: Done column cut off at 1440 | 5 × 232pt columns overflowed the 1176pt board. Columns are 218pt now. |
| 8 | `App.test.tsx` desktop test failed (since v4-shell) | Without a machine the desktop shows First run by design; the test now expects that. |

## Each view against its v4 PNG

| View | Shot | Matches | Differs |
|---|---|---|---|
| First run | 07-first-run, 07-first-run-scrolled | Card, three tiles, live checks, versions, project picker with counts, Recent | This host has 20 projects, so the picker pushes Agent logins, the footer and Open app below the fold (the page scrolls). It needs a cap, e.g. the 5 most active plus "Show all". Logins say "claude sign-in unknown" (API gap). "jonggrang found" shows no path. |
| Board | 04-board-kanban | Five columns, counts, empty-column lines, Queued new-task box, gate chips, Show 97 older | No "Needs you · N" filter (nothing needs you), no ⋯ column menus, and no "/" hint in the filter field. Cards have no commit hash or file count: team_status sends neither. |
| Agent workspace | 01-agent-workspace | Header and state pill, Conversation/Terminal, transcript with "Called jonggrang…" rows, composer, right rail | Hook-injected prompts (`[Link: …]`) show as "You" bubbles. The rail is empty for a task-less agent. The reviewer's pane reads as "no structured transcript". |
| Terminal | 02-agent-terminal | Pane header, reflowed live terminal, composer with the ⌘⏎ hint | — |
| Split | 03-agent-split | lead \| reviewer side by side with its own headers, footer "Split · lead \| reviewer" and the counts | The narrow left header squeezes the segmented tabs. |
| Drawer | 05-task-drawer, 05-task-drawer-changes | Id and Done pill, title, author, pipeline, tabs with counts, goal/acceptance/deps/leases/note, memory, per-file diff | Done task: no review footer (correct). The Gate log and Activity tabs were not captured. |
| Inbox | 06-inbox | Header, filter segments with 0s, empty state, key hints | Empty: nothing on this host needs the user. Filled rows would need a throwaway agent, which a worker can't add. |
| Palette | 09-palette | Search, Commands with shortcuts, Agents with ⌘-numbers, footer hints | — |
| Shortcuts | 10-shortcuts | Three columns, every §4 group | Ctrl instead of ⌘ (Linux), as intended. |
| Empty board | (none) | — | This project has tasks. See board.empty.entry.tsx. |

## For the lead (larger than this task)

- First run shows on **every launch**, even with "This computer" remembered and online. The checklist
  connects by itself, so skipping it on relaunch is a product decision: auto-open the last project when
  its checks pass?
- The First run project picker needs a cap for hosts with many projects (see above).
- `pane.mark_seen` fails on this host (jonggrang 0.49 over an older candi). An API gap note for the
  jonggrang2 team: the operator should report `unsupported:` rather than forward a method candi lacks.
- `context_tokens` / `context_budget` are in `jonggrang status --json` but not in the SDK's AgentSummary.

## Round 2 (after v4-transcript-real, v4-firstrun-polish, jonggrang-path)

Same method: Xvfb `:146`, `nsh run --port 8946`, no JG_MOCK, host jonggrang 0.49.0. App storage was isolated with
`XDG_DATA_HOME=<scratch>` so that the first launch really was a first run and the relaunch read only what it
had saved (the user's `~/.local/share/dev.jonggrang.app` was not touched). nsh run was stopped by its
saved process group and started again to relaunch. No agent pane was typed into. Shots are in `round2/`.

| Shot | What it shows | Verdict |
|---|---|---|
| 01-first-run-capped | First run: five most active projects + "Show all 15"; "jonggrang found 0.49.0 · ~/.local/bin/jonggrang"; Agent logins and Open app now fit above the fold | Matches |
| 02-relaunch-first-frame | Second launch, 0.7 s in: already in jonggrang-desktop (no First run)… | **Bug (reported)**: until team_status arrives the board shows the empty-project onboarding, "no tasks yet" and "No lead agent on this team" |
| 03-relaunch-into-project | …and 8 s in: board with 106 tasks, the live agents | Matches |
| 04-board | Board after First run → Open app | Matches |
| 05-conversation-lead | Lead: assistant messages, a Recap, "Called jonggrang…" rows, a Hook card, `[Link]` mail as a jonggrang system card | Matches |
| 06-conversation-reviewer | Reviewer: "Review request" system cards, activity rows, messages; opens at the bottom | Matches; meter reads 126 % (see below) |
| 07-conversation-worker-busy | A working worker (this agent) before the fix below | Live area leaked: `Running cmd… · 5s` glued to the previous message, the `$ cmd` and `(ctrl+b to run in background)` as a raw block, `Tip: …` as a raw block, a trailing "· summary" on messages |
| 08-conversation-worker-fixed | The same after the fix: the running command is a Bash card, the spinner is the Working status line, no tip, no "· summary"; header title ellipsised before the state pill | Matches |

### Fixed in this task

- `bridge/src/screen.rs` (Claude Code's current live area): an indented `Running cmd… · 2s` head is an
  activity that the following `⎿ $ cmd` turns into one Bash card (the live `(3s)` timer is stripped from the
  command); `(ctrl+b to run in background)` is footer; a `⎿` line right under the working spinner (Tip) is
  dropped; the `· summary` hint after a message's last line is dropped. Tested in
  `bridge/tests/screen.rs` (`claude_live_running_command`).
- Agent header (`Workspace.tsx`): the task title now shrinks and ellipsises; the id and the state pill
  keep their size (before, a long title ran under the "Working" pill).

### For the lead

- **Relaunch flash**: the board draws the empty-project onboarding before the first team_status (02). It
  needs a loading state (skeleton or nothing) until the project's status has loaded once.
- **Context meter over 100 %**: the host reports `context_used` 1.26 for the reviewer
  (252 k tokens / `context_budget` 200 k): the budget is wrong for a 1M-context model. The app shows what the
  host says; a jonggrang2 fix (budget per model) or clamping the bar is a decision.
- **Wrapped lines**: transcript text keeps the terminal's soft wraps as hard line breaks (06: "a test covers
  the / found, not-found…"). Unwrapping needs the pane width or a heuristic in `parse_claude`.
- A done card whose assignee was forgotten shows the agent id (`a31`) instead of its old name (03, v4-shell-wiring).

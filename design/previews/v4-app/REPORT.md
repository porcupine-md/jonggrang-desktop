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

# v5 gaps: the app against the v4 mockups, element by element

Sources. The mockups are `design/previews/v4/01..10`. The app shots are `design/previews/v4-app/*.png` and
`design/previews/v4-app/round2/*.png`, all taken against the real local host at 1440×900. I checked the code
at HEAD 7351334. I took no new shots: the round 2 shots came after the last UI change that matters here
(v4-polish-3 changed only loading, unwrap and meter clamping, and the code was read for those).

Legend: **✓ present** (matches) · **≈ wrong** (there, but looks or behaves differently) · **✗ missing**.
Paths are relative to `app/src/` unless they start with `bridge/`.

Filled states that don't occur on this host (approval card, queued chip, inbox items, failed gate, lease
requests, empty board) were checked against the code and the mock-data entries (`*.entry.tsx`), not against
real shots. Those rows say "(code)".

---

## 0. Ranking: what the user notices first

1. **Composer is a bare text box** (01, 02): it has no recipient picker, no attach, no model picker (only a
   label, when present at all), no autonomy picker, and a `@` that is plain text, not a button. The meter
   shows "53%" instead of "124k / 200k". Send is a text pill "Send ⏎", not the round arrow button. Every
   agent screen shows this.
2. **The transcript is mostly grey summary lines and walls of text, not cards** (01 vs round2/05–08). Tool
   calls become "Called jonggrang, ran 1 shell command". Tool cards use text glyphs (`›`, `$`, `✎`, `▤`)
   instead of line icons. Cards don't expand on click. Raw diff output fills whole screens as one
   mono block (round2/08).
3. **Sidebar agent rows say "Working" / "Waiting for a task"** instead of what the agent is doing
   ("Edit src/login/Form.tsx +9 −1", "Bash cargo test -p gateway"). Unread shows as a blue dot, not the red
   count badge. The Agents section has no "+".
4. **Icons are missing almost everywhere**: the header tabs, the task chip, Stop, attach, the approval shield,
   check circles, the board filter, New task, column ⋯, the drawer pop-out, the palette rows. The app draws
   text glyphs (✓ ✖ ◌ ⚠ ▣ ⋯ ✕ +) where the mockups draw Lucide line icons. It reads as unfinished.
5. **Right rail is empty for most agents** ("lead has no task.", round2/05). The mockup rail is always full.
   With a task, it lacks "Since", "last run", the harness avatar and age on lease requests, and the circled
   check icons.
6. **Board cards lack the foot meta** (commit hash / "3 files") and status pills next to the assignee. Columns
   lack ⋯ menus. The header lacks the filter icon and "/" hint, the chevrons on the chip menus, and the "N"
   hint on New task.
7. **Header details**: the status pill has a glyph prefix ("◐ Working", "○ Idle") that the mockup doesn't. The
   rail toggle uses the 4-square `grid` icon instead of the right-panel icon. The Conversation/Terminal tabs
   have no icons.
8. Drawer, inbox, first run, palette and shortcuts are close. Their gaps are listed per screen below.

---

## 1. Agent workspace: Conversation (01-agent-workspace)

Files: `screens/agent/Workspace.tsx` (header, layout), `screens/agent/Transcript.tsx`,
`screens/agent/ApprovalCard.tsx`, `screens/agent/Composer.tsx`, `screens/agent/Rail.tsx`,
`screens/agent/model.ts`, `ui/Icons.tsx`.

### 1.1 Header (52 pt)
| Element (mockup) | State | Change |
|---|---|---|
| Harness icon 20 pt, rounded square, orange "C" | ✓ | — |
| Name 16 semibold, `worker · claude` muted 13 | ✓ | — |
| Task chip: **checkbox-square icon** + mono id + title, raised bg, h-28, radius 6 | ≈ no icon | Add `square-check` icon (14, muted) before the id in `Workspace.tsx` `workspace-task`. |
| Status pill `Needs you` (amber on amber-bg, no glyph, 12/18, px-8) | ≈ app prints "● Needs you" / "◐ Working" / "○ Idle" | Drop the glyph in `StatePill` (Workspace.tsx). The mockup pill is text only. Idle is a neutral pill. |
| Segmented: **message-square icon** + "Conversation", **terminal-square icon** + "Terminal"; container bg surface, h-32 | ≈ labels only | Add 14 pt icons to `Segmented`. The mockup has a 1 px hairline border around the segment container. |
| Split icon (columns-2) | ≈ uses `split`, close enough, but it only shows when another agent has a pane | Always show it, disabled with a tooltip when no other agent can be split. |
| Right-rail toggle (**panel-right** icon) | ≈ uses `grid` (4 squares), round2 shots | Use the `inspector` icon (already in Icons.tsx) for `workspace-rail`. |
| ⋯ more | ✓ | — |
| Bottom hairline | ✓ | — |

### 1.2 Transcript
| Element | State | Change |
|---|---|---|
| Claim divider "Claimed session-store · leases … · 10:42", faint 12, centred | ✓ when the parser finds it (code) | — |
| User bubble: right-aligned, max 520 w, raised, radius 10, "You" 11 muted + 14 text | ✓ | Hook-injected `[Link: …]` now become system cards (round2/05). ✓ |
| Assistant text Inter 14/21, foreground | ✓ | Soft wraps are unwrapped in v4-polish-3. ✓ |
| **Tool card** 34 pt: chevron icon, **file-text / file-pen / file-plus / terminal / search icon**, verb bold 13, mono target, right meta (`212 lines`, `+24 −6`, `exit 1 · 6 failed · 4.1s`) | ≈ text glyphs `› $ ✎ ▤`; meta ✓ | In `Transcript.tsx` `ToolCard`, replace `TOOL_GLYPH` with `Icon` names: Read→`file-text`, Edit→`file-pen`, Write→`file-plus`, Bash→`square-terminal`, Grep/Glob→`search`, others→`wrench`. The chevron becomes the `chevron` / `chevron-down` icon (12, faint). |
| Tool card click toggles expand (shows output tail) | ✗ not pressable | Wrap the 34 pt row in a BaseButton that toggles a per-item `expanded` signal. Failed Bash stays expanded by default. |
| "Diff ↗" link on Edit/Write, blue 12 with `arrow-up-right` icon | ≈ "Diff ↗" is a text arrow; it shows only for `tool === "edit"`, so a Write that `toolKind` maps elsewhere loses it | Use the icon. Check that `toolKind` maps Write to `edit`. |
| `+24` green / `−6` red in the meta, separately coloured | ≈ meta is one muted string | Split `toolMeta` into parts in `model.ts` and colour the + and − parts. |
| Failed Bash card: red border, red-bg, red verb, expanded tail in red mono, right meta red | ✓ (code) | — |
| **Summary lines** "Called jonggrang, ran 1 shell command" (app only) | ≈ extra: the mockup shows every tool as a card at Normal density | These come from the bridge's collapsed Claude Code rows (`bridge/src/screen.rs` `is_activity`). At Normal density, expand them into one compact card per call when the scrollback has the calls (`ctrl+o` detail isn't on screen). Otherwise draw them as a single tool card, "jonggrang · 3 calls", with the `wrench` icon, not centred faint text. |
| Long raw blocks (diff output, build log) drawn as one giant mono box (round2/08) | ≈ | Cap `tx-raw` at 12 lines with a "Show all N lines" toggle. A diff-looking block (`^\d+ [+-] `) becomes a collapsed "Edit" card. |
| **Agent message card**: teal 3 px bar, **mail icon**, `lead → worker-2` bold, "message" faint, age right ("3m"), text 13 | ≈ `✉` glyph, no age on the right | Icon `mail` (teal). Add the age when the item has a timestamp. |
| System card (jonggrang) blue bar | extra, fine | — |
| Working status line: spinner arc, "Working · 63 s · 11.4k tokens", esc chip, "to stop" | ≈ `◐` glyph instead of an animated arc | Use the same spinner as the sidebar `StateMark` (working). |

### 1.3 Approval card (code)
| Element | State | Change |
|---|---|---|
| Amber border 1 px, amber-bg tint, radius 10, padding 14 | ✓ | — |
| **shield-alert icon** amber + "worker-2 wants to run a command" semibold + "Bash · waiting 1m" muted | ≈ `⚠` text glyph | Icon `shield-alert` 14. |
| "Raw prompt ⌄" on the right, muted 12 | ✓ | Use the `chevron-down` icon. |
| Mono block: `$ rm -rf …` 13 strong; reason 12 muted "Clear the stale build cache first · cwd ~/code/app" | ≈ no cwd | Append `· cwd <pane cwd>` from the pane. |
| Buttons: **Deny** (red text on red-bg, `esc` chip) left-aligned; then right-aligned "Always allow rm 3" (ghost, no bg), "Allow for session 2" (bordered neutral), "Allow once 1" (amber, dark text) | ≈ all buttons right-aligned; non-primary ones all `bg-raised` | In `ApprovalCard.tsx`, put Deny on the left with a flex spacer. The "other" role picks the style by index: always → ghost, session → outline. |
| Focus ring when the card has keyboard focus (1/2/3 answer) | ✗ | Make the card focusable and handle 1/2/3 keys when focused (spec §4). Today only esc works, via the panel. |

### 1.4 Queued chip (code)
| Element | State | Change |
|---|---|---|
| h-36 row, "Queued" blue pill, quoted text, "sends when worker-2 is free" faint | ✓ | — |
| **pencil icon**, **x icon** (icon buttons), then "Send now" bordered button | ≈ text buttons "Edit" "Remove" | Use `IconButton` with `pencil` / `close` and tooltips. |

### 1.5 Composer (see §11 for the recipient picker)
| Element | State | Change |
|---|---|---|
| Container: radius 12, surface, **1 px border turning blue (primary) while focused** | ≈ border never changes | Add a focus state. The mockup has a blue border on the focused composer (01, 03). |
| Input 14/20 with inline `@src/api/client.ts` **blue mono chip inside the text** | ≈ chips are drawn as a separate row above the input, and the raw `@path` stays in the text | nsh Input has no rich text. Keep the text, but render mentions as chips in a row above the input only when the input is not focused, or tokenise: show the chip row and strip `@path` from the visible text (store the paths apart). Decide in the chunk. |
| **Recipient chip** (mockup §11: `to @lead ▾`) | ✗ | See §11. |
| Toolbar left: **`@` icon button** (at-sign), **paperclip icon button** (attach) | ≈ `@` is static text; ✗ attach | `@` inserts "@" and opens the picker. Attach opens the file dialog, or the project file picker when the host can't upload (no operator upload: API gap, note it). Attached files go in as `@path` mentions. |
| **Model picker** "opus-5.5 ⌄" muted 13 | ≈ plain label, shown only if `summary.model` is a string (never on this host: round2 shows none) | Show the harness default when the model is unknown ("claude"). Add a chevron. The menu lists the harness models; selecting one sends `/model <id>` into the pane (typeToTerminal), which Claude Code supports. |
| **Autonomy picker** "shield icon + Ask before commands ⌄", 3 values (Ask before commands / Auto-accept edits / Bypass) | ✗ | Show the current mode from the pane footer (`bypass permissions on`, `accept edits on`), parsed in `bridge/src/screen.rs` (footer line). Changing it sends `shift+tab` presses via pane_keys until the parsed mode matches. |
| **Context meter**: 56 px bar (fill **foreground-ish**, track raised) + "124k / 200k" faint mono-nums | ≈ reads "53%", "126 %" shown as "100%+" | `context_tokens` isn't in the SDK AgentSummary (REPORT.md). Read `context_tokens` / `context_budget` from `team_status` (the store already has `summary.context_tokens`). If the budget is absent, show `kTokens(tokens)` alone. The bar fill in the mockup is lighter (`text-muted` on `raised`). ✓ |
| **Stop**: square icon + "Stop" + `esc` chip, bordered neutral, only while busy | ≈ no square icon | Add the `square` icon. |
| **Send**: round 28 pt button, blue (primary) with **arrow-up** icon; disabled = raised with a muted arrow | ≈ "Send ⏎" / "Queue ⏎" text pill | Use an icon button with a tooltip "Send ⏎" / "Queue ⏎". In the split's mini composer the mockup keeps "Queue ⏎" as text plus "Stop". That's fine. |
| Placeholder "Message worker-2…" | ✓ | — |
| ⇧⏎ newline, ⏎ send/queue, ⌘⏎ type | ✓ | — |

### 1.6 Right rail (320)
| Element | State | Change |
|---|---|---|
| Section titles 11 semibold caps, muted, hairline separators, 16 padding | ✓ | — |
| TASK: right-aligned id faint; title 16 semibold; goal 13; **Deps ✓ · Lane · Since** trio; acceptance gate in a mono box | ≈ "Status: running" instead of "Since 10:42"; a dep done has no ✓ | Replace Status with Since (the claim time, from the task's `claimed_at`/events). Show ✓ after done deps. |
| No task: "lead has no task." and nothing else (round2/05–06) | ≈ rail is 90 % empty | For a task-less agent, show: AGENT (role, harness, model, pane id, cwd), RECENT TASKS (last 3 done by it, with commit), MESSAGES (last link mail). Or collapse the rail by default for lead/reviewer. Decide: fill it. |
| CHECKS: **circle-check green / circle-x red / loader blue / circle dashed faint** icons + label, `›` separators; "last run 10:58" right | ≈ text glyphs ✓ ✖ ◌, pending is amber not blue; no "last run" | Use icons. Pending review uses the blue spinner. "last run" comes from the gate event time. |
| Failed gate box: red-bg, "Gate failed locally: 6 tests in src/session" red, **send icon** + "Send failure to agent", "Log" | ≈ no icon; the line is the last fail line | Add the `send` icon. Summarise the fail count when the log shows `N failed`. |
| CHANGED FILES: M/A badge 16 square (blue/green tint), mono path, +/− right; header "3 · +71 −8" | ✓ | — |
| LEASE REQUESTS: card with **harness avatar** + "worker-1 asks for" + age right "2m"; mono glob; quoted reason; Release / Release + commit / Keep | ≈ no avatar, no age | Add `HarnessIcon` size 16 and the request age to `LeaseRequestCard`. |
| LEASES: mono globs | ✓ | — |

---

## 2. Agent workspace: Terminal (02-agent-terminal)

Files: `screens/agent/Workspace.tsx`, `screens/panes/AgentView.tsx` (framed), `screens/panes/PaneView.tsx`,
`screens/agent/ApprovalCard.tsx` (`PromptBar`).

| Element | State | Change |
|---|---|---|
| Pane frame: radius 10, hairline border, bar h-30: **terminal-square icon** + program "claude" + mono `w1:p3 · 118×36 · ~/code/app` faint | ≈ app bar shows a harness avatar + agent name + "no task · ~/KOKO/…"; no pane id or size | In the framed AgentView bar: show the program name, the pane id, `cols×rows` and cwd, as in the mockup. |
| Bar right: **copy / search / external-link** icons | ≈ app shows split / maximise / ⋯ | Swap to copy (selection or screen), search (find in scrollback), pop out (open the pane in its own window or a split). |
| Terminal body JetBrains Mono 12.5 on bg | ✓ | — |
| Detected-prompt bar: **scan icon** amber + "Permission prompt detected in the terminal" + "keys go to the pane" + No esc / "Yes, don't ask again 2" / Yes 1 (amber) | ≈ `▣` glyph (code) | Icon. |
| Composer placeholder "Message worker-2…  Enter queues while busy · ⌘⏎ types straight into the terminal" | ✓ | Same composer gaps as §1.5. |
| Right rail | ✓ same as §1.6 | — |
| "Update ready · Reload" pill at the top (02/03 app shots) | dev-host only | — |

## 3. Split (03-agent-split)

Files: `screens/agent/Workspace.tsx` (`Workspace`, `AgentPanel` split), `screens/agent/Composer.tsx` (mini).

| Element | State | Change |
|---|---|---|
| Two panels, gap 8, radius 10; the focused one has a blue 1 px border | ✓ | — |
| Panel header h-44: harness, name, **mono task-id chip**, status pill, compact segmented, maximise, close | ≈ the task chip is there; the status pill has a glyph; when the panel is narrow the segmented overflows (REPORT) | Drop the glyph. Let the name/chip shrink first, and use icon-only tabs under 480 w. |
| Mini composer: single-line input, bordered (blue when focused) + "Queue ⏎" bordered button + square icon "Stop" | ≈ input + "Send ⏎" pill | Mini mode: outline Queue/Send button + Stop with the square icon. |
| Terminal panel in a split: **unframed** terminal filling the panel (mockup right) | ≈ app frames it again inside the panel (a double frame, 03 app) | In a split, render the terminal without the inner frame and bar. |
| Status bar h-28: "Split · worker-1 \| reviewer", `⌘\` **key chip** "split", `⌘⌥←→` chip "move focus"; right "2 working · 1 needs you · 1 failed · 1 blocked" | ≈ key hints are inline text, not chips | Use `KeyBar`/key-chip styling (as in the inbox hints). |

## 4. Board (04-board-kanban)

Files: `screens/board/Kanban.tsx`, `screens/board/kanbanModel.ts`, `ui/Tasks.tsx`, data in
`store/backend.ts` + `bridge/src/remote.rs`.

### Header
| Element | State | Change |
|---|---|---|
| "Board" 16 semibold + "app · 96 tasks · 3 in flight" muted | ✓ | — |
| Filter field 220 w, **search icon**, placeholder "Filter tasks", **"/" key hint** right, raised bg | ≈ no icon, no "/" hint | Add both in `Kanban.tsx` header. |
| "Assignee: all ⌄" chip with a chevron | ≈ no chevron | Chevron icon. |
| "Needs you · 3" chip | ≈ shown only when the count > 0 (REPORT) | Keep it always, with the count (0 dims it). |
| "Mine ⌄" | ≈ no chevron (the mockup's Mine has a menu: mine / assigned to lane) | Chevron + menu, or drop the chevron in the spec. |
| "+ New task" primary with **plus icon** and **N key chip** | ≈ "+ New task" text, no chip | Plus icon, N chip. |

### Columns
| Element | State | Change |
|---|---|---|
| Column head: coloured dot, name 14 semibold, count faint, **⋯ menu** right | ≈ no ⋯ | Column menu: "Collapse", "Sort by updated/id", for Done "Show all". |
| Empty column line ("Gate passed and committed; waiting for a reviewer lane.") | ✓ | — |
| New-task box at the top of Queued: **blue 1 px border** (focused), "Add 2FA…" 14, "The lead plans it" faint, "Add ⏎" primary | ≈ grey border, placeholder style; fine when unfocused | A focus border. |
| "Show 84 older" under Done | ✓ | — |

### Card
| Element | State | Change |
|---|---|---|
| Radius 8, surface, 12 padding, mono id 12 faint, gate **icon** + "gate" right (green circle-check / red circle-x / blue loader) | ≈ text glyph ✓ / ○ | Icons. The running gate gets the blue spinner. |
| Title 14 medium strong, 2 lines | ✓ | — |
| "↳ after login-form" 12 faint per dep | ✓ (code) | — |
| Foot: harness 16 + name + **state pill** (Needs you amber / Failed red / Blocked violet) or **spinner** when working | ≈ the working spinner is ✓; pills ✓ in code, not seen on host | — |
| Foot right: **commit hash** (done/review) or **"3 files"** (doing) | ✗ | team_status has neither (REPORT). Fetch the commit from the ledger's done event (`Jonggrang-Task` trailer) or the `task_get` note. Get the file count from `git_status` over the task's leases. Log it in `bridge/API_GAPS.txt` if no call fits. |
| Border amber (needs-you), red (failed), **blue (selected / drawer open)** | ≈ check the selected border; the app shows a ⋯ button always on a doing card | Show ⋯ on hover only. Blue border while its drawer is open. |

## 5. Task drawer (05-task-drawer)

Files: `screens/drawer/TaskDrawer.tsx`, `screens/drawer/model.ts`.

| Element | State | Change |
|---|---|---|
| 800 w drawer, scrim over the board | ✓ | — |
| Head: mono id + state pill "Review · code lane" | ✓ (pill text depends on lane) | — |
| **external-link** (pop out) + **x** icons top right | ≈ only ✕ (text) | Add pop-out (opens the assignee workspace), use the close icon. |
| Title 22 semibold | ✓ | — |
| People line: harness + "worker-3 wrote it · reviewer reviewing" + mono "commit a41c9e2 · 2 files · +118 −0" | ≈ no "reviewer reviewing", no commit (app shows "9 files · +109 −9") | Add the reviewer from review_list and the commit (same source as the card). |
| Check strip with **icons** | ≈ text ✓ glyphs | Icons (shared `CheckStrip` with the rail). |
| Tabs: Overview / Conversation / Changes **2** / Gate log / Activity; blue underline | ✓ | — |
| Changes: file header row (chevron, mono path, +112, "1 comment" amber) | ≈ no comment count | Show the pending comment count per file. |
| Diff lines: line number faint, +/− column, green-tinted added lines, **comment icon in the gutter** on hover/with a comment | ≈ verify hover "+ comment" (code has it?) | Check `TaskDrawer.tsx` for the comment affordance. The mockup shows an inline comment bubble (avatar "Y", "You on line 44 · pending", text, amber border). |
| Inline pending comment card inside the diff | (code) | Match the styling: amber 1 px border, radius 8. |
| Review footer: "1 pending comment" amber pill + "sent as one batch"; **send icon** "Send to worker-3"; "Reject with comments ⇧⌘R" red; **check icon** "Approve ⌘⏎" primary | (code) footer only in approval | Icons on the buttons. |
| `.jonggrang/memory/nodes/*.md` files in Changes (app) | extra noise | Fold memory files under one "Memory (2)" row at the end. |

## 6. Inbox (06-inbox)

Files: `screens/inbox/Inbox.tsx`, `screens/inbox/model.ts`, `screens/inbox/attention.ts`.

| Element | State | Change |
|---|---|---|
| Header "Inbox" + "4 need you · 2 done unread"; segments All 6 / Needs you 2 / Reviews 1 / Failed 1; "**check-check icon** Mark all read" | ≈ "✓ Mark all read" text glyph | Icon. |
| Section heads: "NEEDS YOU 2" amber caps, "REVIEWS WAITING FOR YOU", "FAILED GATES" red caps, "DONE · UNREAD" | (code) check the colours: the mockup colours the Needs-you and Failed heads | — |
| Item card: harness, **agent bold**, verb, **task chip** (mono id + title in a raised chip), kind pill right (Permission amber / Question amber / Review · product lane blue / Failed · 2 tests red), age | ✓ (code) | — |
| Permission body: mono block `$ …` + "Bash · reason"; "**arrow-up-right** Open agent"; Deny esc / Always allow … 3 / Allow for session 2 / Allow once 1 | ≈ same button styling issue as §1.3 | Share `AnswerButtons` styles. |
| Question: text, reply field with ⏎ hint, quick-reply chips right | ✓ (code) | — |
| Review: "**circle-check** gate passed", commit, "3 files +142 −18", "✓ code lane approved by reviewer"; Open review ⏎, Approve ⌘⏎ | ≈ commit depends on the same data gap as the board | — |
| Failed gate: red border, mono log with red FAILED lines, "Task is in review, leases released" faint; **file icon** Gate log, Retry R, **send icon** "Send failure to worker-3" primary | (code) | Icons. |
| Done · unread one-line rows: green check icon, mono id, title, harness + name, commit, age | (code) | — |
| Focused item blue outline | ✓ (code) | — |
| Key hint bar | ✓ | — |
| Empty state (app) | extra, fine | — |

## 7. First run (07-first-run)

Files: `screens/firstrun/FirstRun.tsx`, `screens/firstrun/model.ts`.

| Element | State | Change |
|---|---|---|
| Window title "jonggrang" centred faint at the top (mac titlebar) | platform | — |
| Title "Connect a machine" 22 semibold, subtitle muted | ✓ | — |
| Card 600 w | ≈ app ~568 w, less top margin (title at y 77 vs 139) | Centre the card vertically (the mockup has about 100 pt more top space). |
| Tiles: **laptop icon** "Use this computer" / **terminal** "SSH" / **qr-code** "Pair" | ≈ house icon on "Use this computer", grid icon on Pair | Laptop and QR icons (add them to Icons.tsx). |
| CHECKS line + "this computer · host" + **refresh icon** "Re-check" | ✓ | — |
| Step rows: **circle-check** green icons (16), label 14, right detail | ≈ a bare ✓ glyph, no circle | Use `circle-check` / `circle-x` / `circle-alert` / loader icons. |
| Project rows: letter avatar, name, mono path `~/code/app · main` (**home-relative, with branch**), agent count, ✓ | ≈ absolute `/home/ibnu/…` paths, no branch | Shorten to `~` and append the branch when known. |
| Agent logins: ⚠ amber row, per-harness chips "claude signed in" green / "pi not logged in" amber, explanation, fix box with **Copy** + **Run in terminal** | ≈ "claude sign-in unknown" (API gap); no "Run in terminal" | Add Run in terminal (opens a shell pane on that machine with the command). |
| Footer: "Checks re-run when the window gets focus", "Continue without pi", "Open app ⏎" | ✓ (Continue shows only on partial failure) | — |
| RECENT rows: server icon, name, transport + projects, dot + online/offline, last used, chevron | ✓ | — |

## 8. Empty board (08-empty-board)

Files: `screens/board/Kanban.tsx` (empty box), `shell/Sidebar.tsx` (idle lines). There's no real-host shot.
Checked against `board.empty.entry.tsx` and the code.

| Element | State | Change |
|---|---|---|
| Columns stay, count 0, one line each | ✓ (code) | — |
| Centred box 640 w: harness icon + "What should the team build?" 18 semibold + explanation | ✓ (code) | — |
| Goal field (blue focus border), **"to @lead" chip**, "@ file" button, "**arrow-up** Send to lead ⏎" | ≈ check the "to @lead" chip; this is the same recipient control as §11 | Reuse the recipient chip from §11. |
| "OR START FROM" three rows with icons (search, flask, file-text) + arrow right | (code) check the icons | — |
| Foot "ⓘ Prefer to write tasks yourself? Use New task (N). You can also talk to the lead any time with ⌘L." | (code) | ⌘L must work on the Board (§11). |
| Idle agent rows say what they wait for ("Waiting for a goal from you", "Idle · no task", "Idle · nothing to review") | ≈ every idle agent says "Waiting for a task" (round2) | Role-aware text in `Sidebar.tsx` `fallbackActivity`: lead → "Waiting for a goal from you" when the board is empty; reviewer → "Idle · nothing to review"; worker → "Idle · no task". |

## 9. Palette (09-palette)

Files: `screens/overlays/Palette.tsx`, `screens/overlays/entries.ts`.

| Element | State | Change |
|---|---|---|
| 640 w, search icon, query 16, esc chip | ✓ | — |
| Group heads COMMANDS / AGENTS / TASKS / FILES | ✓ | — |
| Command rows with a **leading icon** (circle-check, circle-x, eye…) + label + muted context ("Review · product lane") + shortcut chip + ⏎ on the selected row | ≈ no leading icons; every command shows a muted "view" | Give each command an icon. Replace "view" with a real context line, or nothing. |
| Contextual commands first ("Approve rate-limit", "Reject … with comments", "Open review queue · 1 waiting") | ≈ an empty query shows static views (Board, Inbox, Activity, Files, Memory, Machines) | Rank the contextual commands (reviews, needs-you, failed retries) above navigation when any exist. |
| Agent rows: harness, name, task · activity, **status pill**, ⌘7 | ≈ no activity, no pill | Add both. |
| Task rows: **kanban icon**, mono id, title, status pill | (code) check | — |
| File rows: **file icon**, path, "+96 −4 in rate-limit" | (code) check | — |
| Footer hints ↑↓ move, ⏎ run, ⌘⏎ open in split, `>` commands, `@` agents, `#` tasks, "All shortcuts ⌘/" | ✓ (label "Shortcuts" vs "All shortcuts") | Copy: "All shortcuts". |

## 10. Shortcuts (10-shortcuts)

File: `screens/overlays/ShortcutsSheet.tsx`, `shell/menu.ts` (keymap).

| Element | State | Change |
|---|---|---|
| Three columns, groups, key chips | ✓ | — |
| "Board, Agents, Inbox" fits on one line | ≈ truncated "Board, Agents,..." (Linux Ctrl chips are wider) | Let the label wrap, or use narrower chips ("Ctrl 1"). |
| BOARD has "Open the task drawer ⏎" | ✗ in the app sheet | Add it to the keymap. |
| INBOX "Retry a failed gate R" | extra in the app (spec §4 has R) | Fine. |

---

## 11. Composer recipient picker (not in the v4 PNGs; required by this task and spec §4 "⌘L")

A new design, in the v4 style. Files: `screens/agent/Composer.tsx`, a new `screens/agent/Recipient.tsx`,
the Board's empty box and a Board composer (`screens/board/Kanban.tsx`), and the ⌘L keymap in `shell/menu.ts`
/ `shell/Desktop.tsx`.

| Element | State | Spec |
|---|---|---|
| Recipient chip at the left of the composer toolbar: harness icon 14 + "worker-2" + chevron, raised, h-24, radius 6 | ✗ | Default: the agent of the workspace. In a split: that panel's agent. |
| Menu on click: the live agents (harness, name, role/task, status pill, ⌘-number), "lead" first on the Board; type to filter | ✗ | Picking one retargets the draft, and the placeholder becomes "Message <agent>…". On an agent workspace, sending to another agent sends there and leaves the view where it is. Show a toast "Sent to lead" with a "View" link. |
| `@agent` at the start of the text switches the recipient (and the `@` picker lists agents before files) | ✗ | `@lead …` → the chip becomes lead and the token is removed from the text. `@path` stays a file mention. |
| Board: ⌘L opens a composer docked at the bottom of the Board, addressed to the lead ("to @lead ▾") | ✗ (⌘L only focuses an agent composer) | The same Composer with `recipient="lead"`. Esc closes it. The empty-board box uses the same chip. |
| Sending to an agent the user isn't viewing while that agent is busy | — | It queues in the store as now, and the chip shows on that agent's workspace. |

---

## 12. Sidebar (all screens)

File: `shell/Sidebar.tsx`, activity in `store/agentModel.ts` (`activityOf`), `ui/Chrome.tsx` (`SidebarRow`).

| Element | State | Change |
|---|---|---|
| Project switcher: letter avatar 28, project 14 semibold, "devbox › ~/code/app · main", **chevrons-up-down** icon | ≈ `›` chevron; the branch is often cut off by the long path | Use the up-down chevrons icon. Middle-truncate the path so "· main" stays visible. |
| Search + sidebar toggle icons top right | ✓ | — |
| Nav: Board **⌘1** hint, Agents count "6", Inbox amber badge "3" | ✓ | Agents count ✓. |
| "Agents" section label + **"+" button** (add agent, lead action) | ✗ | Add an IconButton `plus` that opens the add-agent flow (`agent_add` if the operator allows; else disabled with a tooltip). |
| Row line 1: harness 16, name 14 semibold, task id muted (role · task for non-workers: "lead · plan", "reviewer · rate-limit") | ≈ lead shows "lead" only, reviewer "reviewer" without its task id | Show `role · task` for non-workers when they have a task. |
| Status mark right: spinner (blue arc), hollow dot, amber/red/violet dots | ✓ | — |
| Row line 2: **the last activity**: "Edit src/login/Form.tsx +9 −1", "Bash  cargo test -p gateway", "Sent login-form notes to worker-1", "Wants to run rm -rf target/ …" (amber), "Gate failed · 2 tests" (red), "Waiting on login-form" | ≈ "Working" / "Waiting for a task" / "jonggrang-path done" | `activityOf` falls back to `program_status.msg`. Use the agent's last transcript tool item (verb + target + ±) when the transcript cache has one. Poll a light screen read for non-focused agents, at most every 5 s, only while they work. "Waiting on <dep>" for task_wait. |
| Right of line 2: **red count badge** (unread needs-you/failed count: "2", "1") or the age | ≈ a blue 7 px dot for unread output | Red count badge (CountBadge) for attention items of that agent. Keep the blue dot only for "new output, nothing needed". |
| Selected row: raised bg, radius 8 | ✓ | — |
| "Shells (5)" fold (app only) | extra | Fine, but it shouldn't push agents: keep it under the agents. ✓ |
| Footer: green dot + "devbox" + "iroh · 24 ms" faint + gear | ≈ "This computer  Local" without latency | Show the latency for local too ("local socket · 2 ms"), which the first run already measures. |

---

## 13. Cross-cutting

- **Icons** (`ui/Icons.tsx`). These are missing and needed by the chunks: `square-check`, `message-square`,
  `square-terminal`, `file-text`, `file-pen`, `file-plus`, `wrench`, `mail`, `shield-alert`, `at-sign`,
  `paperclip`, `square` (stop), `arrow-up`, `arrow-up-right`, `external-link`, `copy`, `circle-check`,
  `circle-x`, `circle-alert`, `circle-dashed`, `loader` (spinner), `check-check`, `refresh`, `laptop`,
  `qr-code`, `server`, `chevrons-up-down`, `scan`, `flask`, `eye`, `info`, `x`. Every text glyph used as an
  icon (✓ ✖ ◌ ⚠ ▣ ✉ ✎ ⋯ ✕ › ⌄) should go, except inside key chips.
- **Pills**: one `StatePill` (no glyph) shared by the header, cards, palette and drawer (`ui/Kit.tsx` has
  `Pill`). Workspace.tsx has its own copy.
- **Data gaps** behind visible gaps: context tokens/budget (meter), task commit + file count (cards, drawer,
  inbox), claim time (rail "Since"), per-agent last action (sidebar), current model and autonomy mode
  (composer), harness logins (first run). Record each in `bridge/API_GAPS.txt` if the chunk can't get it from
  `team_status`, the ledger or the pane screen.

---

## 14. Implementable chunks (leases don't overlap)

Order: **C1 first** (icons and shared pills; the others use them). C2–C6 can then run in parallel.

### C1. Icon set + shared pills/check strip (small, first)
- Leases: `app/src/ui/Icons.tsx`, `app/src/ui/Kit.tsx`, `app/src/ui/index.ts`, `app/src/ui/KitGallery.tsx`, `app/src/ui/ui.test.tsx`
- Add every icon in §13, a `Spinner` (animated arc), `StatePill` without a glyph, `CheckStrip`
  (Leases›Gate›Review›Commit with icons and a "last run" slot), and `KeyChip`. Show them in the kit gallery.
- Gate: `cd app && nsh check && nsh test src/ui`

### C2. Composer + recipient picker + ⌘L
- Leases: `app/src/screens/agent/Composer.tsx`, `app/src/screens/agent/Recipient.tsx`, `app/src/screens/agent/composer.test.tsx`, `bridge/src/screen.rs` (footer mode parse only; coordinate with C3 if it needs screen.rs), `app/src/shell/menu.ts`
- §1.5 and §11: recipient chip and menu, `@agent` switch, `@`/attach buttons, model picker (`/model`),
  autonomy picker (shift+tab to target mode), meter "124k / 200k" from `context_tokens`/`context_budget`,
  Stop with icon, round send button, focus border, mini variant, ⌘L on the Board (a docked composer to the
  lead; the Board hosts it through a prop; C4 renders the slot).
- Gate: `cd app && nsh check && nsh test src/screens/agent && nsh test src/screens/panes`

### C3. Transcript, approval card, queued chip, header, rail
- Leases: `app/src/screens/agent/Workspace.tsx`, `app/src/screens/agent/Transcript.tsx`, `app/src/screens/agent/ApprovalCard.tsx`, `app/src/screens/agent/Rail.tsx`, `app/src/screens/agent/model.ts`, `app/src/screens/panes/AgentView.tsx`, `app/src/screens/panes/workspace.test.tsx`
- §1.1–1.4, §1.6, §2, §3: header icons and pill, tool-card icons + click expand + coloured ±, collapse of
  "Called …" summary rows into cards, raw-block cap, message-card icon/age, spinner, approval layout
  (Deny left, button styles, shield, cwd, focus + 1/2/3), queued icon buttons, rail Since/last run/icons/
  task-less rail, lease-request avatar+age, terminal frame bar (pane id, size, copy/search/pop out), split
  without the double frame, status-bar key chips.
- Gate: `cd app && nsh check && nsh test src/screens/agent && nsh test src/screens/panes`

### C4. Board + drawer + empty board
- Leases: `app/src/screens/board/**`, `app/src/screens/drawer/**`, `app/src/ui/Tasks.tsx`
- §4, §5, §8: filter icon + "/" hint, chevrons, N chip, always-on Needs you chip, column ⋯ menus,
  card gate icons, commit/file-count foot (with the store call it needs through C6 or a documented gap),
  hover-only ⋯, selected blue border, drawer pop-out/close icons, reviewer + commit in the people line,
  per-file comment count, memory-files fold, review footer icons, the docked ⌘L composer slot, the empty-box
  recipient chip (uses C2's `Recipient`).
- Gate: `cd app && nsh check && nsh test src/screens/board && nsh test src/screens/drawer`
- Deps: C1, C2 (Recipient) for the empty box and the ⌘L slot.

### C5. Inbox, first run, palette, shortcut sheet
- Leases: `app/src/screens/inbox/**`, `app/src/screens/firstrun/**`, `app/src/screens/overlays/**`
- §6, §7, §9, §10: icons throughout, approval button styles in inbox items, first-run card centring,
  laptop/QR tiles, circled step icons, `~`-relative paths with branch, Run in terminal, palette command icons
  and context lines, contextual commands first, agent rows with activity + pill, "All shortcuts",
  the "Open the task drawer ⏎" row, no label truncation.
- Gate: `cd app && nsh check && nsh test src/screens/inbox && nsh test src/screens/overlays && nsh test src/screens/machines`

### C6. Sidebar + activity line + data plumbing
- Leases: `app/src/shell/Sidebar.tsx`, `app/src/shell/status.ts`, `app/src/store/agentModel.ts`, `app/src/store/backend.ts`, `app/src/store/types.ts`, `app/src/store/agentModel.test.tsx`, `bridge/src/remote.rs`, `bridge/API_GAPS.txt`
- §12 and the data side of §13: the real activity line (last tool item, "Waiting on <dep>", role-aware idle
  text), red count badge per agent, "+" add agent, `role · task` for non-workers, up-down chevrons and
  middle-truncated path, footer latency; store fields for `context_tokens`/`context_budget`, task commit and
  file count, claim time (consumed by C2/C3/C4); gaps written to API_GAPS.
- Gate: `cd app && nsh check && nsh test src/shell && nsh test src/store`
- Note: C2/C3/C4 read these fields with a fallback (show nothing when absent), so they needn't wait for C6.

After C2–C6: a real-host screenshot round (Xvfb, REPORT.md method) against 01–09 to close this list.

---

## v5 real-host round (v5-realhost-check, jonggrang 0.50.0)

Method: Xvfb `:147` 1440×900, `nsh run --port 8947`, isolated `XDG_DATA_HOME`, a throwaway team
(`jonggrang up --ask`, session `v5rh`, lead haiku + worker-1 claude) torn down afterwards
(`down`, `projects forget`). Shots: `design/previews/v5/*.png` (numbers = the v4 mockup they answer;
11-* = the recipient picker). No other project's pane was typed into.

### Flow checked on the real host
| Step | Result |
|---|---|
| First run: logins (`harness_status`), jonggrang path, project picker | ✓ 07-first-run ("claude signed in", "0.50.0 · ~/.local/bin/jonggrang") |
| Empty board, Kanban and List | ✓ 08-empty-board, 08-empty-board-list |
| Trust-folder prompt answered in the Terminal tab (keys reach the pane) | ✓ 02-agent-terminal-trust |
| Send to the viewed agent; reply and tool cards in Conversation (`agent_transcript`) | ✓ 01-agent-workspace, 01-transcript-failed-tool (red failed card) |
| Permission prompt → approval card → Allow once | ✓ after the fixes below (01-agent-workspace-approval) |
| Queue a message while busy (host prompt queue), chip, delivered after | ✓ 01-agent-workspace-queued |
| Recipient picker → lead, "Sent to lead · View" toast, reply in the lead's Conversation | ≈ keyboard only (see bugs); 11-* |
| Stop button shows while the target works (`agent_interrupt`) | ✓ shown; not pressed (the run ended first) |
| Board with tasks, Kanban and List; task drawer | ✓ 04-board-kanban, 04-board-list, 05-task-drawer |
| Inbox with a live permission item | ✓ 06-inbox |
| Palette, shortcuts, split | ✓ re-shot in v5-fix-board-toasts: 09-palette, 10-shortcuts (Ctrl everywhere on Linux), 03-split |

### Fixed in this task
- **Approval card on a real 0.50 host** (`store/agentModel.ts needsInputOfHost`): the host sends
  `answer_keys` `1 2 3` for Claude's 4-row prompt (no `4. No`), so the card had no Deny. When the
  parsed screen offers every host key plus more, its keys win.
- **Deny could approve**: without a parsed screen, key `3` was labelled "No", but in Claude's 4-row
  prompt 3 is "Yes, and switch to auto mode". Unparsed digit prompts now get an Esc "No (esc)" and no
  unlabeled buttons.
- The card's command was the host's generic "Claude needs your permission": it now comes from the
  transcript's pending tool call (`pendingToolTarget`) when the screen has none. The sidebar line follows.
- After answering, the agent read **Idle** while the approved command ran (host still says
  needs_input until the next hook): an answered prompt now counts as working.
- Button labels (`ApprovalCard.tsx shortLabel`): curly `don’t`, " · auto mode handles…" tails,
  "Switch to auto mode", "Always allow <cmd>" (they overflowed the card before).
- Parallel tool calls (3 × task_add then 3 results) left "Result" cards: a result now fills the
  earliest open call of the trailing run.
- `bridge/src/screen.rs option_box`: an option wrapped onto the next line (long "don't ask again for …
  in /path") broke parsing; up to two continuation lines are joined (test `permission_box_wrapped_option`).

### Open (for the lead)
1. **Recipient menu rows ignore mouse clicks** (no hover either) under Xvfb; filter + ⏎ works. Needs a
   look in `Recipient.tsx` / Composer layout (hit-testing of the menu above the composer), and Esc in the
   composer doesn't close the menu. The toast's "View" did not navigate either.
2. Trust-folder (`needs-trust`) shows "Needs you" but no card in Conversation, and Inbox / "Needs you · N"
   don't count it.
3. Transcript renders markdown raw (``` fences, `code` backticks) and `<task-notification>` as a "You" bubble.
4. Error toasts for other projects: "candi is not running … sessions/send-e2e" (a stale session) and
   "Project is ambiguous" at first run; two needs-you toasts stack on top of each other.
5. Board "Needs you · 0" while the Inbox has 1 (it counts tasks only). Kanban card foot "1 file" clips
   at the card edge. Drawer says "worker-1 wrote it" for a task the lead added.
6. New Claude Bash prompt layout (dotted rules around the command): the parser's title is "This
   command requires approval" and command is empty; the app falls back to the transcript. MCP prompts
   show `$ jonggrang — Task Done Tool: (MCP)` with a `$`.
7. Worker idle line says "Waiting for a task" (§8 wanted "Idle · no task"); key hint "⌘⏎" on Linux.
8. Host gap: `needs_input.text` is a generic "Claude needs your permission" and `answer_keys` omits the
   last row; the host could send the command and all keys (bridge/API_GAPS.txt).

### v5-fix-board-toasts (real host, Xvfb, throwaway project `v5w5shots-*`, forgotten afterwards)
- Open 4 fixed: background failures (snapshots, polling, the automatic session follow, `quiet` reads) go to
  `store.backgroundError`, a quiet line on the Machines page ("Background: … · 3× · 2m"), never a toast;
  `project_ambiguous` never toasts. Toast stacks lay out a toast height plus 8pt apart (no overlap).
  First run showed no stray toasts.
- Open 5 fixed: Board "Needs you · N" = `store.attentionIn("needs-you")` (the Inbox's section). The card foot's
  name shrinks so the meta never clips. Drawer: "added by lead · worker-1 wrote it" (the host sends no task
  author, so it's the team's lead until it does; API gap).
- Open 7 fixed: worker idle line "Idle · no task" ✓ on the real host. Drawer hints, split footer, composer,
  workspace and inbox hints use `shortcutLabel` (Ctrl on Linux).
- Open 1 re-checked with the mouse: a recipient-menu row click switches the recipient ✓ (11-recipient-mouse);
  "Sent to worker-1 · View" toast (11-sent-toast), and clicking View navigates to worker-1 ✓. The Board's empty
  box said "Sent to the lead" for any recipient: it now names the agent.
- Still open: under xdotool, Ctrl+Shift+/ and Ctrl+\ did not reach the app (Ctrl+K did); the sheet and the split
  were opened with the mouse. A "worker-1 finished" toast showed right after View had navigated to worker-1.

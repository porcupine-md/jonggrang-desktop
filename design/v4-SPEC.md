# v4 desktop spec: agent workspace, kanban, attention

Status: mockups for user approval. Research: `.jonggrang/research-v4.md`. The visual language stays v3
(`design/refs/ANALYSIS.md`, `docs/design/tokens.md`). What changes is the information architecture and
the interaction. Pencil index: `design/pencil-v4.txt`. Previews: `design/previews/v4/`.

## 1. Information architecture

One window is one **project on one machine**. The sidebar is always visible:

1. Project switcher: `project`, `machine › path · branch`. Opens a list of machines › projects
   (projects with 0 agents go under a "More" fold). Fixes the flat list of 18 projects and the tab flood.
2. Nav: **Board** (⌘1), **Agents** (⌘2), **Inbox** (⌘3) with an amber attention count.
3. Agent rows (⌘4…⌘9 jump): harness icon, name, task id (role is shown for non-workers), status
   mark, then the last activity line (amber when it needs you, red when it failed), and an unread badge or age.
4. Footer: connection (dot, machine, transport, latency) and settings.

There are no candi tab chips in the top bar. Sessions and tabs are internal. A split is a view
of agents the user chooses.

Views: Board (kanban) · Agent workspace (Conversation | Terminal, optional split of 2) · Task drawer
(over the Board) · Inbox · First run · Palette.

## 2. Status model (one everywhere: rows, cards, pills, notifications)

| State | Meaning (source) | Mark | Colour |
|---|---|---|---|
| working | pane output in the last ~5 s or program_status busy | spinner arc | `$v3-blue` #80A5FC |
| needs-you | permission prompt or question detected, lease request to me, review waiting for me | amber pill / dot | `$v3-amber` #E1A24F on `$v3-amber-bg` |
| idle | agent alive, no task or waiting for input with no question | hollow dot | `$v3-faint` #58595C |
| blocked | task blocked or waiting on a dep/path (task_wait) | violet dot / pill | `$v4-violet` #A992F2 |
| failed | gate failed (task in review after a failed gate), pane exited non-zero | red pill / dot | `$v3-red` #F24346 |
| done | task done / approved | green dot, gate ✓ | `$v3-green` #7FC98B |

Priority when several apply: needs-you > failed > blocked > working > idle > done.
Red is used only for failed states and count badges. Harness colours: Claude #D97757, pi #5B6B8C.

## 3. Screens and components

### 3.1 Agent workspace (01-agent-workspace.png)
- **Header** (52): harness icon, agent name, `role · harness`, task chip (`id` mono + title, click opens the
  drawer), status pill, Conversation | Terminal segmented tabs (⌘J / ⌘T, remembered per agent), split,
  right rail toggle, more (restart, stop agent, copy pane id).
- **Transcript**, bottom-anchored:
  - Dividers for claim / lease events.
  - User prompts as right-hand bubbles.
  - Assistant text in Inter 14.
  - **Tool cards**: one 34pt line: chevron, icon, verb, mono target, meta (lines, `+a −d`, `exit n · summary · time`).
    Edit and Write have a "Diff ↗" link that opens the drawer Changes tab at that file. Failed Bash cards are red and
    expanded with the tail of the output. Density toggle in the ⋯ menu: Summary / Normal / Verbose.
  - **Agent message cards**: teal bar, `from → to`, text.
- **Approval card**, pinned above the composer:
  - Title `<agent> wants to run a command`, the tool and how long it has waited.
  - The raw command and its reason in a mono block, and a "Raw prompt" disclosure with the captured terminal box.
  - Buttons: Deny (esc), Always allow `<cmd>` (3), Allow for session (2), Allow once (1, amber). Each button sends the
    exact key the CLI expects. Lease requests and reviewer verdicts use the same card shape.
- **Queued chip**: when Enter is pressed while the agent is busy, the message becomes a chip with a "Queued" badge,
  "sends when <agent> is free", and Edit / Remove / Send now. Only one chip per agent; a new message edits it.
- **Composer**:
  - Multiline; `@` opens a file picker (inserted as a blue mono chip); `/` runs commands; attachments.
  - Toolbar: model, autonomy (one picker, three values), context meter (tokens used / window).
  - Stop (esc) is shown while the agent is busy. Send ⏎; ⇧⏎ inserts a newline.
- **Right rail** (320):
  - TASK: title, goal, deps, lane, since, and the acceptance gate command.
  - CHECKS strip: Leases → Gate → Review → Commit. A failed gate shows "Send failure to agent" and "Log".
  - CHANGED FILES: M/A badge, path, +/−.
  - LEASE REQUESTS: Release / Release + commit / Keep.
  - LEASES: globs.

### 3.2 Terminal tab (02-agent-terminal.png) and split (03-agent-split.png)
- A framed pane: a bar with the program, pane id, size and cwd; copy / search / pop out.
  JetBrains Mono 12.5 on `$v3-bg`.
- While a permission box is on screen, a **detected-prompt bar** shows the same quick keys as the approval card
  ("keys go to the pane").
- The composer stays. ⌘⏎ types the text straight into the terminal (pane_send). Enter queues or sends.
- Split: two agent panes side by side, each with its own header, Conversation | Terminal toggle,
  maximise, close and a mini composer.
  - The focused pane has a blue outline.
  - ⌘\ splits; ⌘⌥←/→ moves focus.
  - The status bar sums up the team.

### 3.3 Kanban board (04-board-kanban.png)
- Header: title, `project · N tasks · M in flight`, a filter field (/), chips (Assignee, Needs you · n, Mine),
  and New task (N).
- Columns: **Queued · Doing · Review (approval) · Blocked · Done**. Done shows the last 4, then "Show N older".
  Review says "Gate passed and committed; waiting for a reviewer lane".
- Card:
  - Head: mono id and the gate result (✓ pass / ✗ fail / ◌ running).
  - Title, and "↳ after <dep>" for each dep.
  - Foot: assignee harness + name + status (pill for needs-you / failed / blocked), then the commit hash or the file count.
  - Border: amber for needs-you, red for failed, blue for selected.
- The **New task box** sits at the top of Queued: a title, then "The lead plans it", then Add ⏎. It goes to the lead as a
  prompt (the lead writes paths / gate / deps).
- Cards are not dragged between columns: state comes from jonggrang. A drag to Review or Done is refused.
  The card menu has Retry (failed), Cancel, and Reassign when the API allows it.

### 3.4 Task drawer (05-task-drawer.png)
- An 800-wide drawer over the Board with a scrim. Esc closes it.
- Head: id, state pill (`Review · code lane`), title, people, commit · files · ±, check strip.
- Tabs:
  - **Overview**: goal, acceptance, deps, leases, memory learned.
  - **Conversation**: the assignee's transcript, with the same cards as §3.1.
  - **Changes**: a unified diff per file. Hover a line for "+ comment". Comments stay pending.
  - **Gate log**: the gate output, with failures highlighted.
  - **Activity**: the event timeline.
- Review footer:
  - Pending comment count, "sent as one batch".
  - **Send to <assignee>**: the comments go as one prompt with file:line references.
  - **Reject with comments** (⇧⌘R): the comments become the reason.
  - **Approve** (⌘⏎).

### 3.5 Attention inbox (not drawn yet)
- A list grouped as Needs you (permission prompts, questions, lease requests), Reviews waiting, Failed gates,
  and then Done (unread).
- Each item: agent, task, the actual question or command (mono), age, and an inline action: the approval buttons,
  Approve / Open review, Send failure to agent / Retry, Release / Keep.
- J / K move through items, Enter opens the item, and ⌥⌘A jumps to the next needs-you item from anywhere.
  "Mark done" clears an item.

### 3.6 First run / connect, and the empty board (not drawn yet)
- A centred "Connect a machine" card.
- Choices: **Use this computer** / SSH (`user@host`) / Pair (QR, ticket or URI), plus recent machines.
- A live checklist: reachable → jonggrang found (version) → project chosen → agent logins detected (claude, pi).
  A failed step shows its fix command with a copy button, e.g. `jonggrang attach --remote host` (API gap 30).
- Once connected with no tasks, the Board shows a centred box, "What should the team build?".
  It is sent to the lead, with 3 suggested prompts. Each empty column explains itself in one line.
- While reconnecting, the last data stays, greyed, under a banner. Panels never go blank.

### 3.7 Cmd+K palette and shortcut sheet (not drawn yet)
- ⌘K finds agents, tasks, files and commands (New task, Approve, Split, Switch project).
- ⌘/ opens the sheet of the shortcuts below.

## 4. Keyboard

| Key | Action |
|---|---|
| ⌘1 / ⌘2 / ⌘3 | Board / Agents / Inbox |
| ⌘4…⌘9, Ctrl+Tab | jump to agent n / cycle agents |
| ⌥⌘A | next needs-you item |
| ⌘J / ⌘T | Conversation / Terminal tab |
| ⌘L | focus the composer (on the Board: talk to the lead, @agent switches) |
| ⏎ / ⇧⏎ / ⌘⏎ | send or queue / newline / type into the terminal |
| esc | stop the agent (composer empty) / Deny on an approval / close the drawer |
| 1 / 2 / 3 | approval: once / session / always (when the card is focused) |
| ⌘\ , ⌘⌥←→ | split, move focus |
| N, / | new task, filter (Board) |
| ⌘⏎, ⇧⌘R | approve, reject with comments (drawer) |
| ⌘K, ⌘/ | palette, shortcut sheet |

OS notifications only for needs-you, failed and review-ready, and only when that agent is not focused.
The dock badge shows the attention count.

## 5. Data: which operator API call feeds each element

| Element | API (bridge `Remote::…` / event) |
|---|---|
| Project switcher, machines | `machines`, `projects_list`, `host_info`, `workspace_list` |
| Agent rows, header, status | `agents` (AgentSummary: task, harness, model, usage, pane), `pane_list` (program_status, unseen), events `pane.program_status_changed`, `pane.output`, ledger deltas |
| Unread badge | `pane_list.unseen`, `mark_seen` |
| Board columns and cards | `task_list`, ledger event deltas (`apply_delta`), `task_get` for deps/gate/commit |
| New task box | `agent_prompt` to the lead (not `task_add`: the lead plans) |
| Card menu | `task_retry`, `task_cancel` |
| Review footer | `review_list`, `review_approve`, `review_reject` (the reason is the batched comments) |
| Changes tab, changed files | `diff` / `git_diff` (paged), `git_status` |
| Gate log | `task_get` gate output (**gap** if only a summary is returned) |
| Lease requests and leases | ledger deltas (task leases), lease requests: **gap** (no operator call to release/keep) |
| Transcript | **`agent_transcript` — API GAP** |
| Needs-you state, the question | **needs-input state — API GAP**. Confirms from the host: `pending_confirms`, `host.confirm_*` |
| Approval buttons | `pane_keys` (the exact key: `1`, `2`, `3`, `Escape`) |
| Queued chip | **prompt queue — API GAP** |
| Composer send, Stop | `agent_prompt` / `pane_send`; Stop = `pane_keys Escape` |
| Terminal tab | `pane_stream` (iroh/lite) or `pane_read_with` polling (stdio, gap 27) |
| Context meter, model | `agents` usage / model |
| Memory in Overview | `memory_search` with the task paths |

### API gaps (asked of jonggrang2) and the fallbacks until they exist
- **agent_transcript** (structured turns from the harness session log: Claude Code JSONL, Codex sessions).
  Fallback: the Conversation tab shows a structured view parsed from the terminal. It shows the last question,
  the permission box (command + options) and the status line. Tool cards come from `●`/`└` lines where they parse;
  otherwise there is a "Live terminal" notice and a link to the Terminal tab.
- **needs-input state** (agent is waiting for the user, with the prompt text and options).
  Fallback: parse the pane screen (`pane_read`) for the permission box / `(y/n)` / a trailing question,
  after `pane.output` goes quiet. Host confirms come from `pending_confirms`.
- **prompt queue** (queue a prompt until the agent is idle; list / edit / cancel it).
  Fallback: the app holds the queue per agent in memory and sends it with `agent_prompt` / `pane_send` when
  the state goes idle. The queue is lost if the app quits, and the chip says so.

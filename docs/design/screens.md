# Screens: data needs

For every screen and widget in [README.md](README.md): which operator API call
or event feeds it. All tool names, parameters and result fields are from
`jonggrang2/docs/api.md` (generated from `crates/jg-mcp/src/operator_spec.rs`).
Section anchors there are `api.md#<tool>`.

Legend:

- **Snapshot**: a `tools/call` made on open / on reconnect / after an
  `events_wait` `reset`.
- **Live**: kept current by `events_wait` (long-poll, `cursor`, `timeout` <= 60s,
  optional `kinds`, `project`, `pane` filters). Events seen in api.md:
  candi `workspace.created|closed|focused|renamed`, `tab.created|closed|focused|renamed`,
  `pane.created|closed|focused`, `pane.agent_status_changed` (`agent_status`, `from`,
  `pane`, `tab`, `workspace`, `project`), `pane.output_matched`; ledger
  `task.*`, `review.*`, `agent.*`, `lease.*`, `operator.*` (`seq`, `at`, `agent`, `task`, `project`).
- **Action**: a write tool, with its control-mode confirm rule.
- ⛔ **GAP**: the data is **not available from the operator API today**. Each
  gap says what is missing and the fallback the app uses until it exists.
  The bridge task keeps the authoritative list in `bridge/API_GAPS.txt`.

Device modes (`read-only`, `control`, `full`) gate actions: in `read-only` every
Action control is hidden (not just disabled) and a `read-only` badge shows in
the toolbar. In `control`, actions marked "confirm" wait for the user to
accept the prompt in candi on the host; the app shows a pending state
("Waiting for confirm on <host>...") and maps `denied by the user` /
`timed out` / `nobody attached` to a toast.

## 0. Global data model (shared store)

One store per connected machine, filled by snapshots and patched by events:

| Store slice | Snapshot | Live |
|---|---|---|
| machines | local bridge store (saved pairings) | connection state machine in bridge |
| projects | `projects_list` → `{session, projects:[{name,path,running,status,session,workspace,last_used,last_session}]}` | `workspace.created/closed` → re-run `projects_list` |
| sessions | `session_list` → `{scope, sessions:[{name,running,default}]}` | none ⛔ (no session events; poll when the machine page is open) |
| workspaces | `workspace_list` → `{session, workspaces:[{id,number,label,focused,tabs,panes,project}]}` | `workspace.*` |
| tabs | `tab_list` → `{tabs:[{id,workspace,label,focused,panes}]}` | `tab.*` |
| panes | `pane_list` → `{panes:[{id,workspace,tab,title,cwd,focused,kind,project,agent?{name,role,status,project}}]}` | `pane.created/closed/focused`, `pane.agent_status_changed` |
| board (per project) | `team_status` → `{project,tasks,agents,leases,approvals}` | `task.*`, `review.*`, `agent.*`, `lease.*` → patch or re-run `team_status` (debounced 250ms) |
| task detail | `task_get` | `task.*` with that id → re-fetch |

Reconnect: on `reset: true` from `events_wait`, drop the cursor and re-run
every snapshot.

## 1. Desktop shell

### 1.1 Toolbar and title bar (README §4.2)

| Widget | Source | Notes |
|---|---|---|
| Breadcrumb machine › project › agent | bridge connection list + `projects_list` + `pane_list[].agent` | sibling menus from the same store |
| Status pills (working / needs you / approval, all machines) | derived: `pane_list[].agent.status` per machine; approvals from `team_status.approvals[]` per running project | Live: `pane.agent_status_changed`, `review.*` |
| Mode pill (`read-only` / `control`) | pairing reply `mode` (bridge) | `full` shows nothing |
| Offline / reconnecting | bridge connection state | |
| New ▾: New Agent / Shell / Task / Open Project / Pair | Actions `agent_add`, `tab_create` / `pane_split`, `task_add`, `project_open` / `project_new` / `project_clone`, bridge pairing | |

### 1.2 Menu bar (README §4.3)

Static items. Enabled state comes from the selection and the device mode
(`read-only` hides actions). Each item maps to the same action as its toolbar,
context menu or view button (rows in 1.4–1.6 and §3–4). Items marked ⛔ in
those rows are hidden from the menus.

### 1.3 Sidebar: Inbox, Activity, Machines › Projects › Agents (README §4.4)

| Widget | Source | Notes |
|---|---|---|
| Machines: name, connection glyph, mode | local bridge store (saved pairings) + connection state machine | |
| Projects per machine: name, running, path | `projects_list` → `projects[]` (`name,path,running,status,session,workspace`) | Live: `workspace.created/closed` → re-run `projects_list` |
| Project done/total, approval count | `team_status.tasks[].status`, `team_status.approvals[]` | Live: `task.*`, `review.*` (debounced 250ms) |
| Agents per project: name, role, harness, status | `team_status.agents[]` (`id,name,role,kind,status,context_used`) joined with `pane_list[].agent` (`name,role,status,project`) | Live: `agent.*`, `pane.agent_status_changed` |
| Agent second line: task id | `team_status.tasks[]` where `assignee == agent.name` and status in claimed/running/waiting | |
| Agent second line: blocked kind (`permission`/`question`/`auth`) and message | ⛔ **GAP** (G3): OSC 7501 records (`kind`, `msg`, `progress`, `app`, child ids) are readable only via candi's socket API (`agent-control.md`), not via operator tools or `events_wait`. Fallback: status phrase only ("needs you"); full mode with `candi_call` enabled may call the candi method. |
| Agent second line: last output line | `pane_read {pane, lines:1}` for visible rows, 1 Hz | plain text |
| Context % | `team_status.agents[].context_used` (0..1) | ⛔ partial GAP: no event when only context use changes; refresh `team_status` every 15s while visible |
| Shells group (plain panes of the project) | `pane_list[]` with no `agent` and `project` = this project | Live: `pane.*` |
| Other shells (no project) | `pane_list[]` with no `project` | |
| Unread dot / Inbox count | ⛔ **GAP** (G4): the API has no seen/unseen flag. Fallback: the app keeps its own unread set (a pane becomes unread on a `pane.agent_status_changed` to `done`/`error`/`blocked` while not visible in any window, cleared when shown). |
| Activity unread dot | app-side: events received since the Activity view was last shown | |
| Reorder machines / projects | app-side only (persisted per user) | |

### 1.4 Main area: tabs and agent view (README §4.5)

| Widget | Source | Notes |
|---|---|---|
| Tabs | app-side (open items per window, persisted) | not candi tabs; candi's `tab_list` is shown only in the machine page and palette |
| Tab glyph (agent status) | `pane_list[].agent.status` | Live: `pane.agent_status_changed` |
| Agent header: name, harness, role, project, machine | `team_status.agents[]` + `pane_list[]` | |
| Agent header: task id, title | `team_status.tasks[]` / `task_get {id}` | Live: `task.*` |
| Agent header: status phrase | `pane_list[].agent.status`; blocked kind ⛔ G3 | |
| Agent header: status since | ⛔ **GAP** (G14): no timestamp of the last status change in `pane_list`. Fallback: time of the event seen since connect, else hidden. |
| Approve button | `review_approve {task}` when the task is in `team_status.approvals[]` | |
| Needs-you callout with Yes / No | ⛔ needs G3 for the question text; v1 shows "worker-1 needs input" and Yes / No send `pane_keys ["y"]` / `["n"]` only when the last screen line ends in `(y/n)` (heuristic, `pane_read`) | |
| Esc (interrupt) | Action `pane_keys {pane, keys:["esc"]}` (never confirm for agent panes) | |
| **Terminal content (live, with colour)** | ⛔ **GAP — the biggest one** (G1): `pane_read` returns *plain text* (no ANSI attributes), last N lines, polled. There is no per-pane live output stream over the operator stream. The `term` stream (`jonggrang/term/1`) streams VT bytes but of the **whole candi UI** (rendered TUI), which this app must not show. Fallback for v1: Terminal widget fed by `pane_read {pane, screen:true}` polled at 4 Hz for visible panes (1 Hz for the inspector / hover previews), rendered monochrome; `events_wait {pane, output:<regex>}` for waits. Needed: a `pane_stream` (VT bytes per pane, with resize-free "viewer" semantics) or `pane_read {ansi:true}`. |
| Scrollback, Export Scrollback | `pane_read {pane, lines<=2000}` | plain text |
| Typing into the pane | Action `pane_send {pane,text,enter}`, `pane_keys {pane,keys[]}` (**confirm if not an agent pane**) | Keystroke-level latency is poor (one tool call per chunk); the app batches typed text and sends on Enter, special keys immediately via `pane_keys`. |
| Composer / Prompt… | Action `agent_prompt {agent, text}` (agents); `pane_send` + `pane_keys enter` (shells, confirm) | |
| Attachments | ⛔ **GAP** (G11): no upload. Hidden. | |
| Mouse in pane (click, wheel to app) | ⛔ **GAP**: no mouse-event tool. Wheel scrolls the app's own scrollback view. | |
| Copy | local (text from `pane_read`) | |
| Find in pane | local over `pane_read` text | |

### 1.5 Splits (README §4.5)

| Widget | Source | Notes |
|---|---|---|
| Split layout of a tab | app-side tree (per window, persisted) | independent of the host; candi's own split tree is not exposed (G2) and not needed |
| Split header per pane | same sources as the agent header | |
| Resize / equalise / zoom split | app-side only | does not change the host |
| New Shell in split | Action `pane_split {pane, direction: right|down, cwd}` or `tab_create` | creates a real host pane |
| Close Shell | Action `pane_close` (**confirm if not an agent pane**) | closing a *split* only removes it from the app layout |
| Host layout ▸ (preset, board on host, compact) | Actions `layout_apply {project, tab, preset, board}` / `layout {..., save}`, `board_hide`, `board_show`, `compact {action}` | project context menu only |
| Reveal Pane on Host | Action `pane_focus`, `workspace_focus`, `tab_focus` | moves the host's focus; never confirm |

### 1.6 Inspector (README §4.6)

| Segment | Source | Notes |
|---|---|---|
| Task | `task_get {id}`; deps statuses from `team_status.tasks[]` | Live: `task.*` with that id |
| Agent | `team_status.agents[]`; usage from `report.usage`; host location from `pane_list[]` (`workspace`, `tab`) + `workspace_list` labels | |
| Leases | `team_status.leases[]` (`glob,task,holder`) | Live: `lease.*` |
| Changes | `diff {task}` file headers | |
| Messages | ⛔ partial GAP: link messages are not an operator tool; v1 hides the section unless `report` exposes them | |
| Memory | `memory_search {path: <task paths>}` | |
| File History | `report` → `tasks[]` (`touched`, `commit`) filtered by path | |

### 1.7 Status bar (README §4.7, optional)

| Widget | Source | Notes |
|---|---|---|
| Machine connection + mode | bridge | |
| Project agent counts | derived from `pane_list[].agent.status` | |
| Task progress, approvals | `team_status` | |

### 1.8 Toasts, system notifications, badges (README §4.8)

| Event (notifications.md) | Source |
|---|---|
| `all_done` | derived: every task in `team_status` is done/cancelled after a `task.done` event |
| `gate_failed` | `task.review` ledger event (via `events_wait kinds:["task"]`) |
| `rejected` | `task.rejected` (`rejected_by`, `reason`) |
| approval needed | `review.*` / `task.approval` ledger event |
| `ci_failed` | `ci.failed` (`workflow`, `branch`, `run`) — only if the operator forwards non-task ledger kinds ⛔ unverified: api.md lists `task.*, review.*, agent.*, lease.*, operator.*`; `ci.*` is not listed. Treat as GAP. |
| `stuck` | `agent.stuck` (`reason`) |
| `lead_waiting` | ⛔ **GAP**: computed inside the board process (20s idle rule), not an event. Approximation: lead pane `pane.agent_status_changed` → `idle`/`blocked` for > 20s and no open task. |
| needs-attention / finished (OSC 7501 / hooks) | `pane.agent_status_changed` (`agent_status` = blocked / done / error) |
| Toast text from a host `notify` call | ⛔ **GAP**: `notify` shows a toast *in candi*; it is not delivered to API clients as an event. |
| Dock / tray badge count | the app-side needs-you set (1.3) | |

Desktop system notifications use the OS notification centre (macOS
`UNUserNotificationCenter`, Linux freedesktop notifications) while the app
runs; the operator stream stays open in the background, so no push relay is
needed on desktop. Mobile push notifications while the app is backgrounded:
⛔ **GAP** (G13): the operator stream needs an open connection; there is no
push relay. v1 uses background fetch + local notifications where the OS
allows it.

## 2. Desktop dialogs, palette and context menus (README §5.7–5.8)

| Surface | Data | Notes |
|---|---|---|
| Context menus (agent, shell, project, machine, task, file, pane) | the target's ids from the store | actions as in §1, §3, §4 |
| Command palette | union of machines, projects (`projects_list`), workspaces / tabs / panes (`workspace_list`, `tab_list`, `pane_list`), agents, tasks (`team_status.tasks`), seen file paths, memory (`memory_search {query}`), and the static command list | Live: `workspace.*`, `tab.*`, `pane.*` |
| Activity view | `events_wait` history kept app-side (ring buffer of `pane.agent_status_changed` + `task.*` + `review.*`) | ⛔ partial GAP (G8): no history call for candi events; ledger history is in `report {since}` (tasks, gate runs, commits) but not agent state changes. The app shows only what it saw since it connected, plus `report` for task history. |
| Machine page: sessions | `session_list`; move a team: `session_move {project,target}` (**confirm always**) | create / rename / kill session ⛔ GAP (G10, no tools) |
| Machine page: projects, Open Project… | `projects_list`; open: `project_open {project}`; new: `project_new {name}`; clone: `project_clone {url}`; start/stop: `team_up` / `team_down` (**confirm always**) | |
| Project page: team | `team_get {global}`; Edit Team…: `team_set` (**confirm always**) | |
| Project page: branches | `branch {action:list|show}`; New Branch…: `branch {action:create}`; close (**confirms**) | |
| New Agent… | Action `agent_add` (never confirm) | |
| Restart / Stop / Rename agent | `agent_restart`, `agent_stop`, rename ⛔ unless `agent_rename` is exposed | |
| Restart Agents ▸ (Idle only / All) | `agent_restart` per agent | |
| Rename shell | app-side pane name (host rename ⛔ G10) | |
| Keyboard Shortcuts, Settings | static / app-local; Settings ▸ Machines from the bridge store | |
| Pair Machine… | bridge pairing (ticket + code) | |

## 3. Board view (README §5.3)

| Widget | Source | Notes |
|---|---|---|
| Header: project, progress bar (done / total), counts by status | `team_status.tasks[].status` | Live: `task.*` |
| Task table (DataTable): glyph, id, title, status, assignee, deps | `team_status.tasks[]` / `task_list {status}` (`id,title,status,assignee,deps`) | |
| Leases column / lease list | `team_status.leases[]` (`glob,task,holder`) | Live: `lease.*` |
| Approvals with review lanes | `team_status.approvals[]` | Live: `review.*` |
| Agents panel | `team_status.agents[]` | |
| Task detail sheet: goal, paths, accept, role, note, deps, assignee | `task_get {id}` | |
| Task detail: gate output of the last failed run | ⛔ **GAP**: `task_get` returns note etc.; the gate log is not exposed (notifications.md: "Gate output and logs never go into a notification"). Partial: `report` has gate runs and failures per task (counts/times), not the log text. |
| Task detail: changeset diff | `diff {task, max_bytes}` | unified text → DiffView |
| Task detail: commit | `report` → `tasks[].commit` | |
| Task detail: waits / handoffs / timeline | `report {since}` → `tasks[]` (times, waits, handoffs) | |
| Events / log panel | `events_wait kinds:["task","review","agent","lease"]` (live) + `report {since}` (history) | ⛔ partial GAP: no "last N ledger events" call; `report {all:true}` is a summary, not the raw event list. |
| Usage / cost | `report.usage` | |
| Memory browser | `memory_search {query,path,limit}`, `memory_get {id}` | |
| Branch teams | `branch {action:list|show}`; create/close (**close confirms**) | |
| Actions: add task | `task_add {id,title,goal,paths,deps,accept,agent,role,...}` | |
| Actions: cancel / retry / revert | `task_cancel`, `task_retry`, `task_revert {dry_run}` (**revert confirms unless dry_run**) | UI always runs a `dry_run` first and shows the file list in the confirm dialog |
| Actions: approve / reject | `review_approve {task,note}`, `review_reject {task,reason}` | |
| Actions: import plan | `task_import {plan, dry_run}` | |
| Team config | `team_get {global}`; change: `team_set` (**confirm always**) | |
| Task split / handoff / note (worker-side ops) | ⛔ not exposed to operator (worker MCP tools only). Hidden. |

## 4. Files, Diff and Git view (README §5.4)

| Widget | Source | Notes |
|---|---|---|
| **File tree** | ⛔ **GAP**: no directory listing tool. `files_read` on a directory errors (`<path> is a directory`). Fallback: build the tree from paths seen in `diff` output, task `paths`, lease globs, and `memory` `about`; plus a "Open path..." input. Needed: `files_list {path, depth}`. |
| File content (code / markdown preview) | `files_read {path, max_bytes<=524288}` | Editor (read-only) with syntax highlight; markdown via TextView |
| Uncommitted changes (working tree) | `diff {}` (working tree vs HEAD) | parse unified diff into file list + DiffView |
| Per-task changes ("Changes" view) | `diff {task}` | |
| Git status letters per file | derived from `diff` headers (`new file`, `deleted file`, rename) | untracked files ⛔ GAP: `git diff HEAD` omits untracked files |
| Git log / branches / stash | ⛔ **GAP**: no git log/branch/stash tools. Partial: `report` commits per task. |
| Search in files | ⛔ **GAP**: no grep tool. In-file search is local. |

## 5. Mobile

### 5.1 Inbox (bottom tab 1)

| Widget | Source | Notes |
|---|---|---|
| Agent rows across **all machines**: name, project, machine, state glyph, last line, age | per machine: `pane_list` (kind `agent`, `agent.status`) + `team_status.agents` (role, kind, context) | Live: `pane.agent_status_changed` per machine connection |
| Also non-jonggrang programs with OSC 7501 status | `pane_list[].kind == shell` with an agent status? ⛔ **GAP**: `pane_list` exposes `agent` only for jonggrang agents; OSC 7501 records of shell panes are not exposed. Shell panes are listed under the pane map only. |
| Sort needs-you > working > done > idle | from `agent.status` mapping (tokens.md §6) | |
| Last output line preview | `pane_read {pane, lines: 3}` on change (debounced) | plain text |
| Blocked reason line ("needs permission: allow rm?") | ⛔ **GAP** (OSC 7501 `kind`/`msg`). Fallback: last line of `pane_read`. |
| Age ("2m") | time of the last `pane.agent_status_changed` seen; ⛔ initial value unknown on cold start (no timestamp in `pane_list`) |
| Unread dot | app-side unread set |
| Swipe right: pin / mark read | local |
| Swipe left: send Esc | Action `pane_keys {pane, keys:["esc"]}` |
| Swipe left (2nd action): approve, when the agent's task is in approval | `review_approve` |

### 5.2 Live pane (full screen)

| Widget | Source | Notes |
|---|---|---|
| Terminal | same as 1.5 (⛔ GAP: plain-text polling) | |
| Header: agent name, task, state; swipe to next pane in tab | `pane_list` filtered by `tab`, ordered by id (⛔ no geometric order) | |
| Pane map (mini grid of the tab) | `pane_list` + preset fallback (⛔ geometry GAP) | live thumbnails via `pane_read {screen:true}` at 1 Hz |
| Key bar: Esc, Ctrl, Tab, ←↑↓→, paste | `pane_keys` (`esc`, `ctrl+c`, `tab`, `up`, ...) ; paste → `pane_send {enter:false}` | |
| Compose sheet: text | `agent_prompt {agent, text}` for agent panes (waits for idle), else `pane_send` | |
| Compose: photo / file | ⛔ **GAP**: no upload tool; nothing can put a file on the host. Hidden in v1. |
| Dictation | local OS speech → text → as above | |

### 5.3 Board (bottom tab 2)

Same sources as §3. Mobile shows the task list grouped by status, a sheet for
task detail (`task_get`, `diff {task}`), and approve / reject / retry actions.

### 5.4 Files (bottom tab 3)

Same as §4: uncommitted (`diff`), per-task changes (`diff {task}`), file
viewer (`files_read`). Tree ⛔ GAP as above.

### 5.5 Machines (bottom tab 4)

| Widget | Source | Notes |
|---|---|---|
| Saved machines, connection state, mode | bridge machine store + state machine | |
| Projects per machine, running | `projects_list` | |
| Start / stop team | `team_up`, `team_down` (**confirm**) | |
| Sessions | `session_list`, `session_move` | |
| Pair new machine: scan QR / paste ticket + code / `jonggrang://pair` URI / lite address | bridge pairing (`jonggrang/pair/1`: `{code,name}` → `{expires,mode,ok}`) | the QR encodes the `jonggrang://pair` URI shown by `jonggrang tunnel pair` on the host |
| Unpair / forget | local store | revocation is host-side (`close code 2 revoked`) |
| Pairing expiry | pairing reply `expires` | |

### 5.6 Go-to-anything (Command, pull-down on Inbox)

Same as §2 Go-to-anything, across all machines.

## 6. Gap summary (for the lead / jonggrang2)

| # | Missing in the operator API | Blocks |
|---|---|---|
| G1 | Live per-pane output stream with ANSI attributes (or `pane_read {ansi:true}`) | real terminal rendering, low-latency typing |
| G2 | Pane layout tree / geometry and zoom state | mobile pane map, Reveal Pane on Host by position (desktop splits are app-side and do not need it) |
| G3 | OSC 7501 / hook records (kind, msg, progress, app, children) in `pane_list` and events | blocked reason, progress, non-jonggrang programs in Inbox |
| G4 | Seen/unseen (unread) state per pane | unread dots consistent with candi |
| G5 | Directory listing (`files_list`) and untracked files | file tree |
| G6 | Git log / branches / stash | Git view |
| G7 | Gate output of a failed run | task detail "why it failed" |
| G8 | Raw ledger event history (last N) and candi event history | Activity view, Board events sub-view on cold start |
| G9 | Host `notify` toasts, `lead_waiting`, `ci.failed` as events | notification parity |
| G10 | `tab_rename`, tab move, pane resize, session create/rename/kill | full tab/session management |
| G11 | File upload into a project | compose sheet photo/file |
| G12 | Workspace git branch | branch label on the project page and Files header |
| G13 | Push channel for mobile when backgrounded | mobile notifications |
| G14 | Timestamps of the last agent status change in `pane_list` | Inbox ages on cold start |

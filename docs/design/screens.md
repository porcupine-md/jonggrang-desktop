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
the title bar. In `control`, actions marked "confirm" wait for the user to
accept the prompt in candi on the host; the app shows a pending state
("Waiting for confirm on <host>...") and maps `denied by the user` /
`timed out` / `nobody attached` to a toast.

## 0. Global data model (shared store)

One store per connected machine, filled by snapshots and patched by events:

| Store slice | Snapshot | Live |
|---|---|---|
| machines | local bridge store (saved pairings) | connection state machine in bridge |
| projects | `projects_list` → `{session, projects:[{name,path,running,status,session,workspace,last_used,last_session}]}` | `workspace.created/closed` → re-run `projects_list` |
| sessions | `session_list` → `{scope, sessions:[{name,running,default}]}` | none ⛔ (no session events; poll on open of the Sessions overlay) |
| workspaces | `workspace_list` → `{session, workspaces:[{id,number,label,focused,tabs,panes,project}]}` | `workspace.*` |
| tabs | `tab_list` → `{tabs:[{id,workspace,label,focused,panes}]}` | `tab.*` |
| panes | `pane_list` → `{panes:[{id,workspace,tab,title,cwd,focused,kind,project,agent?{name,role,status,project}}]}` | `pane.created/closed/focused`, `pane.agent_status_changed` |
| board (per project) | `team_status` → `{project,tasks,agents,leases,approvals}` | `task.*`, `review.*`, `agent.*`, `lease.*` → patch or re-run `team_status` (debounced 250ms) |
| task detail | `task_get` | `task.*` with that id → re-fetch |

Reconnect: on `reset: true` from `events_wait`, drop the cursor and re-run
every snapshot.

## 1. Desktop shell (attach parity)

### 1.1 Title bar (TitleBar)

| Widget | Source | Notes |
|---|---|---|
| Machine name + connection glyph | bridge connection state | |
| Mode badge (`read-only` / `control` / `full`) | pairing reply `mode` (bridge) | |
| Session name | `session_list.scope` / `projects_list.session` | |
| Workspace label | `workspace_list` focused entry | |

### 1.2 Workspace sidebar (left, candi `sidebar.rs`)

| Widget | Source | Notes |
|---|---|---|
| Workspace rows: number, label, focused | `workspace_list` (`number`, `label`, `focused`) | Live: `workspace.*` |
| Per-workspace project + running | `workspace_list.project` joined with `projects_list` | |
| Per-workspace tab/pane counts | `workspace_list.tabs`, `.panes` | |
| Per-workspace aggregate agent state (needs-you / working / done dot) | derived from `pane_list[].agent.status` grouped by `workspace` | Live: `pane.agent_status_changed` |
| Git branch of the workspace | ⛔ **GAP**: candi's sidebar shows the branch; no tool returns it. `branch` tool lists *branch teams* only. Fallback: hide; or `branch {action:list}` for branch-team workspaces. |
| Per-workspace unread count | ⛔ **GAP**: candi tracks "unseen" per pane client-side; the API has no seen/unseen flag. Fallback: the app keeps its own unread set (a pane becomes unread on a `pane.agent_status_changed` to `done`/`error`/`blocked` while not visible, cleared when shown). |
| Collapse / expand workspace to its tabs | `tab_list {workspace}` | |
| Click → focus | Action `workspace_focus` (never confirm) | |
| Close workspace | Action `workspace_close` (**confirm always**) | |

### 1.3 Agent section (lower half of the left sidebar, candi `agent_sidebar.rs`)

| Widget | Source | Notes |
|---|---|---|
| Agent row: name, role, harness, status glyph | `team_status.agents[]` (`id,name,role,kind,status,context_used`) | Live: `agent.*`, `pane.agent_status_changed` |
| Context meter | `team_status.agents[].context_used` (0..1) | Live: re-fetch `team_status` on `agent.*` ⛔ partial GAP: no event when only context use changes; refresh `team_status` every 15s while visible |
| Current task of the agent | `team_status.tasks[]` where `assignee == agent.name` and status in claimed/running/waiting | |
| Pane of the agent (for click-to-focus) | `pane_list[]` where `agent.name` matches and `project` matches | |
| Blocked kind (`permission`/`question`/`auth`) and message | ⛔ **GAP**: OSC 7501 records (`kind`, `msg`, `progress`, `app`, child ids) are readable only via candi's socket API (`agent-control.md`), not via operator tools or `events_wait`. Fallback: status only; full mode with `candi_call` enabled may call the candi method. |
| Working progress % | ⛔ **GAP** (same OSC 7501 records). |
| Actions: prompt / restart / stop / add | `agent_prompt`, `agent_restart`, `agent_stop`, `agent_add` (never confirm) | |

### 1.4 Tab bar (candi `tabs.rs`)

| Widget | Source | Notes |
|---|---|---|
| Tabs of the focused workspace: label, focused | `tab_list {workspace}` | Live: `tab.*` |
| Tab status indicator (worst agent state in the tab) | derived: `pane_list` grouped by `tab`, `agent.status` | Live: `pane.agent_status_changed` |
| Unread dot / bell | app-side unread set (see 1.2 GAP) | ⛔ no bell/activity event |
| New tab | Action `tab_create {workspace, label, cwd, focus}` | |
| Close tab | Action `tab_close` (**confirm if the tab holds a shell or the board**) | |
| Click → focus | Action `tab_focus` | |
| Rename tab | ⛔ **GAP**: no `tab_rename` tool (candi has one: `tab.renamed` events exist). Fallback: `candi_call` in full mode, else hidden. |
| Reorder tabs (drag) | ⛔ **GAP**: no move tool. Hidden. |

### 1.5 Pane grid (candi `ui/panes.rs`)

| Widget | Source | Notes |
|---|---|---|
| Which panes are in the active tab | `pane_list` filtered by `tab` | Live: `pane.*` |
| Pane title (`lead · claude`, cwd, ...) | `pane_list[].title`, `.cwd`, `.agent` | |
| Focused pane | `pane_list[].focused` | Live: `pane.focused` |
| **Split geometry** (which pane is left/right/top, ratios) | ⛔ **GAP**: the API returns panes as a flat list, no layout tree or sizes. Fallback: lay panes out from the team's preset (`layout_apply {tab}` without `preset` prints the current preset; `team_get.answers.layout`) — `main-top`, `main-left`, `rows`, `columns`, `grid` — with the board placed per `board` (`right`/`bottom`). Shell panes the user split by hand fall back to a `grid`. |
| Zoomed pane | ⛔ **GAP**: no zoom state in `pane_list`. App tracks its own zoom; Action `pane_zoom {mode}` mirrors it to the host. |
| **Terminal content (live, with colour)** | ⛔ **GAP — the biggest one**: `pane_read` returns *plain text* (no ANSI attributes), last N lines, polled. There is no per-pane live output stream over the operator stream. The `term` stream (`jonggrang/term/1`) streams VT bytes but of the **whole candi UI** (rendered TUI), which this app must not show. Fallback for v1: Terminal widget fed by `pane_read {pane, screen:true}` polled at 4 Hz for visible panes (1 Hz for off-screen thumbnails), rendered monochrome with status colouring; `events_wait {pane, output:<regex>}` for waits. Needed: a `pane_stream` (VT bytes per pane, with resize-free "viewer" semantics) or `pane_read {ansi:true}`. |
| Scrollback | `pane_read {pane, lines<=2000}` | plain text |
| Typing into the pane | Action `pane_send {pane,text,enter}`, `pane_keys {pane,keys[]}` (**confirm if not an agent pane**) | Keystroke-level latency is poor (one tool call per chunk); the app batches typed text and sends on Enter, special keys immediately via `pane_keys`. |
| Mouse in pane (click, wheel to app) | ⛔ **GAP**: no mouse-event tool. Wheel scrolls the app's own scrollback view. |
| Copy | local (text from `pane_read`) | |
| Split pane | Action `pane_split {pane, direction: right|down, cwd}` | |
| Close pane | Action `pane_close` (**confirm if not an agent pane**) | |
| Focus pane | Action `pane_focus` | |
| Resize split by dragging | ⛔ **GAP**: no resize tool; app-side only (does not change the host layout). |
| Apply layout preset | Action `layout_apply {project, tab, preset, board}` / `layout {..., save}` | |
| Board hide/show, compact | Actions `board_hide`, `board_show`, `compact {action}` | |

### 1.6 Hint bar (candi `hint_bar.rs`)

| Widget | Source | Notes |
|---|---|---|
| Key hints | static, per app mode | no data |
| Right side: project, mode, connection, clock | bridge + `projects_list` | |
| Prefix-pending indicator | app input state | |

### 1.7 Toasts / notifications

| Event (notifications.md) | Source |
|---|---|
| `all_done` | derived: every task in `team_status` is done/cancelled after a `task.done` event |
| `gate_failed` | `task.review` ledger event (via `events_wait kinds:["task"]`) |
| `rejected` | `task.rejected` (`rejected_by`, `reason`) |
| `ci_failed` | `ci.failed` (`workflow`, `branch`, `run`) — only if the operator forwards non-task ledger kinds ⛔ unverified: api.md lists `task.*, review.*, agent.*, lease.*, operator.*`; `ci.*` is not listed. Treat as GAP. |
| `stuck` | `agent.stuck` (`reason`) |
| `lead_waiting` | ⛔ **GAP**: computed inside the board process (20s idle rule), not an event. Approximation: lead pane `pane.agent_status_changed` → `idle`/`blocked` for > 20s and no open task. |
| needs-attention / finished (OSC 7501 / hooks) | `pane.agent_status_changed` (`agent_status` = blocked / done / error) |
| Toast text from a host `notify` call | ⛔ **GAP**: `notify` shows a toast *in candi*; it is not delivered to API clients as an event. |

Mobile push notifications while the app is backgrounded: ⛔ **GAP**: the
operator stream needs an open connection; there is no push relay. v1 uses
background fetch + local notifications where the OS allows it.

## 2. Desktop overlays (candi `overlays.rs`)

| Overlay | Data | Notes |
|---|---|---|
| Global menu (Menu) | static items; enabled state from device mode | |
| Context menu (ContextMenu on pane/tab/row) | the target's ids from the store | actions as in 1.4/1.5 |
| Activity (list of recent agent state changes) | `events_wait` history kept app-side (ring buffer of `pane.agent_status_changed` + `task.*` + `review.*`) | ⛔ partial GAP: no history call for candi events; ledger history is in `report {since}` (tasks, gate runs, commits) but not agent state changes. The app shows only what it saw since it connected, plus `report` for task history. |
| Sessions | `session_list`; move a team: `session_move {project,target}` (**confirm always**) | create / rename / kill session ⛔ GAP (no tools) |
| Navigator (tree: workspace → tab → pane) | `workspace_list` + `tab_list` + `pane_list` | Live: `workspace.*`, `tab.*`, `pane.*` |
| Help | static keybinding table | |
| Project picker | `projects_list`; open: `project_open {project}`; new: `project_new {name}`; clone: `project_clone {url}`; start/stop: `team_up` / `team_down` (**confirm always**) | |
| Go-to-anything (Command) | union of projects, workspaces, tabs, panes, agents, tasks (`team_status.tasks`), memory (`memory_search {query}`) | |

## 3. Board (replaces `jonggrang board` TUI)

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

## 4. Files / Git / Changes (replaces `jonggrang files`)

| Widget | Source | Notes |
|---|---|---|
| **File tree** | ⛔ **GAP**: no directory listing tool. `files_read` on a directory errors (`<path> is a directory`). Fallback: build the tree from paths seen in `diff` output, task `paths`, lease globs, and `memory` `about`; plus a "Open path..." input. Needed: `files_list {path, depth}`. |
| File content (code / markdown preview) | `files_read {path, max_bytes<=524288}` | Editor (read-only) with syntax highlight; markdown via TextView |
| Uncommitted changes (working tree) | `diff {}` (working tree vs HEAD) | parse unified diff into file list + DiffView |
| Per-task changes ("Changes" view) | `diff {task}` | |
| Git status letters per file | derived from `diff` headers (`new file`, `deleted file`, rename) | untracked files ⛔ GAP: `git diff HEAD` omits untracked files |
| Git log / branches / stash | ⛔ **GAP**: no git log/branch/stash tools. Partial: `report` commits per task. |
| Issues tab | ⛔ **GAP**: not exposed. |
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
| G2 | Pane layout tree / geometry and zoom state | exact attach pane grid, pane map |
| G3 | OSC 7501 / hook records (kind, msg, progress, app, children) in `pane_list` and events | blocked reason, progress, non-jonggrang programs in Inbox |
| G4 | Seen/unseen (unread) state per pane | unread dots consistent with candi |
| G5 | Directory listing (`files_list`) and untracked files | file tree |
| G6 | Git log / branches / stash | Git view |
| G7 | Gate output of a failed run | task detail "why it failed" |
| G8 | Raw ledger event history (last N) and candi event history | Activity overlay, events panel on cold start |
| G9 | Host `notify` toasts, `lead_waiting`, `ci.failed` as events | notification parity |
| G10 | `tab_rename`, tab move, pane resize, session create/rename/kill | full tab/session management |
| G11 | File upload into a project | compose sheet photo/file |
| G12 | Workspace git branch | sidebar branch label |
| G13 | Push channel for mobile when backgrounded | mobile notifications |
| G14 | Timestamps of the last agent status change in `pane_list` | Inbox ages on cold start |

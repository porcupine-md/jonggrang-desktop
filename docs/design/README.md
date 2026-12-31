# Jonggrang native app: UI design spec

Companion files: [tokens.md](tokens.md) (colours, type, spacing, status
glyphs) and [screens.md](screens.md) (the operator API call or event behind
every widget, with ⛔ marking data the API does not provide today).

## 1. Principles

1. **Native, never a rendered terminal UI.** Every surface is an NSH component
   (`SplitView`, `ResizablePanelGroup`, `Tabs`, `Sheet`, `Command`, `Tree`,
   `DiffView`, `Terminal`, `NavStack`, `Toast`, `DataTable`, `Menu`,
   `ContextMenu`, `Popover`, `Dialog`, `AlertDialog`, `List`, `Editor`,
   `TextView`, `TitleBar`, `InputAccessoryView`). The `term` stream (which
   carries candi's own rendered TUI) is never shown. Only a *pane's* content
   goes into a `Terminal` widget.
2. **Attach parity on desktop.** At >= 1024pt the window reproduces
   `jonggrang attach` / `attach --remote` region for region: the same
   sidebar, tab bar, pane grid and hint bar, the same labels, glyphs, colours,
   ordering and ctrl+b keys. Someone moving from attach should not have to
   learn anything new.
3. **The phone is a remote control for agents** (Rex, herdr mobile). The home
   screen is an inbox of agents sorted by who needs you. You work one pane at a
   time, full screen.
4. **Status is glyph + colour, never colour alone.** Every surface uses the
   same table (tokens.md §6).
5. **Honest about the API.** A widget whose data is missing is hidden (not
   faked) or degrades as screens.md describes. Device mode decides what is
   shown: `read-only` hides every action, and `control` shows a pending state
   while candi on the host asks the user to confirm.

## 2. Breakpoints

Width in points of the window (desktop) or screen (mobile):

| Class | Width | Layout |
|---|---|---|
| mobile | < 640 | bottom tabs, NavStack per tab, sheets (§6) |
| tablet | 640 – 1023 | SplitView: Inbox list + one live pane (§7) |
| desktop | >= 1024 | attach layout (§4–5) |
| desktop-compact | 1024 – 1199 wide or < 700 tall (enter); leave at >= 1280 × 760 | candi auto_compact: sidebar collapses to 32pt, `compact on` offered (§4.6) |

These map candi's cell thresholds at ~8×18pt per cell: mobile `<= 64 cols`
≈ 512pt (rounded up to 640 for touch layouts), auto_compact `cols < 140 or
rows < 35`, leave at `>= 150 × 40`, after a 1s debounce. NSH has no `md:`
prefixes, so the app computes the class from the window size (`wide()`
helper) and switches its layout trees.

## 3. Navigation model

- **Desktop**: one window per connected machine (a menu-bar machine switcher
  for more). Hierarchy as in candi: **session → workspace (space) → tab →
  pane**. The sidebar picks the workspace, the tab bar picks the tab, and the
  grid shows the tab's panes. Board, Files, Git and Changes open as **tabs**
  of the project workspace (candi's new-tab kind chooser), rendered natively.
  Overlays (Go to, Sessions, Activity, Help, Project picker, menus) float
  above. Ctrl+b keys reach everything.
- **Mobile**: bottom tabs Inbox / Board / Files / Machines, each with its own
  NavStack. Detail opens as a pushed page (live pane) or a Sheet (task detail,
  compose, pane map). Go-to-anything is available from every tab: pull down on
  Inbox, or ⌕.
- **Tablet**: a SplitView column replaces the bottom tabs (segmented control
  at the top of the list column).
- **Deep links**: `jonggrang://pair?...` (pairing),
  `jonggrang://machine/<id>/pane/<pane_id>` (from notifications),
  `.../task/<id>`.

## 4. Desktop shell (attach parity)

Source: `candi/src/client/shell/config.rs:420-492` (layout), `render.rs`,
`sidebar.rs`, `agent_sidebar.rs`, `tabs.rs`, `hint_bar.rs`, `ui/panes.rs`.

### 4.1 Regions

```
┌ TitleBar: ● mbp · control · session default ───────────────────────────────────────────────┐
│ spaces                 │  ● agents  │ ! review │   ○ shell   │  +                            │ ← tab bar 28pt (panel_bg)
│                        │┌ ● worker-1 · claude · t1 ───────────┐┌ ◐ worker-2 ───────────────┐ │
│ ◐ jonggrang:proj     ▾ ││ > Allow edit to src/lib.rs? (y/n)   ││ Running cargo test…       │ │
│   main ↑2              ││                                     ││                           │ │
│   ├─ fix-login         ││                                     │└───────────────────────────┘ │
│   └─ docs              ││                                     │┌ build ────────────────────┐ │
│ ○ scratch              ││                                     ││ $ make                    │ │
│ new               menu │└─────────────────────────────────────┘└───────────────────────────┘ │
│────────────────────────│                                                                    │
│ agents         grouped │        pane grid: ResizablePanelGroup of Terminal widgets          │
│ ● worker-1             │                                                                    │
│   worker-1 · claude·t1 │                                                                    │
│ ◐ worker-2             │                                                                    │
│   proj · agents        │                                                                    │
│ ○ board              « │                                                                    │
├────────────────────────┴────────────────────────────────────────────────────────────────────┤
│ NORMAL  ctrl+b prefix  ctrl+b ? keys  ctrl+b v split   3 agents · 1 working · 1 blocked │ 3 panes · tab 1/3  │ ← hint bar 22pt, full width
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Left sidebar** (`ResizablePanel`, 208pt default = 26 cols, 144–288;
  collapsed 32pt; hidden 0), full height above the hint bar, ending in a 1pt
  `surface_dim` separator. It has two vertical sections split 50/50 with a
  draggable divider: **spaces** on top, **agents** below. There is no separate
  right-hand agent column: candi has none.
- **Tab bar**: one 28pt row right of the sidebar, at the top (bottom if the
  user setting says so). Hidden when there is one tab and "hide when single
  tab" is on.
- **Pane grid**: the rest of the area.
- **Hint bar**: the bottom 22pt row, full width under the sidebar too. Hidden
  below 6 rows (~130pt tall).
- **TitleBar** (native only, not in candi): machine, connection glyph, mode
  badge, session. On macOS it sits in the traffic-light row.
- Draw order: sidebar, tab bar, panes, hint bar, toasts, overlays.

### 4.2 Sidebar: spaces section

- Header ` spaces` (`muted`, bold) + one blank row.
- Rows are a `List` of multi-line entries. Default rows:
  `[state_icon, workspace]` then `[branch, git_status]`. A jonggrang team
  workspace adds a row with the team token
  (`5/6 done · 1 approval · 1 blocked`).
- Styles: workspace name `text` bold when focused, `subtext` otherwise. Branch
  in `mauve` when focused, `muted` otherwise. Git status `↑N` in `ok`, `↓N` in
  `error`. Separator ` · ` in `muted`. The focused row background is
  `active_row_bg`, the navigate cursor `selection`, the dragged row
  `surface1`. The drop indicator is a 1pt `accent` line.
- Worktree groups: parent row, children indented with `├─ ` / `└─ ` (`muted`)
  and labelled by branch. A `▸`/`▾` toggle (`accent`) sits at the right edge.
  A collapsed group shows its children's most urgent status.
- Footer: ` new` (project picker) on the left, `menu` (global menu) on the
  right, `● menu` when an update is available.
- A 1pt scrollbar appears on overflow.
- Collapsed (32pt): workspace number + status icon per row, a `─` divider,
  agent number + icon per row, and `»` to expand.

### 4.3 Sidebar: agents section

- A `─` rule, then ` agents` (`muted`, bold) on the left and the sort toggle
  `grouped` | `priority` on the right (click toggles; an active filter label
  shows in `accent`).
- Agent rows: `[state_icon, agent]` then `[pane_or_location]` (pane title,
  else `machine · workspace · tab`). The focused agent has an `active_row_bg`
  background and its name in `text` bold. Others show the name in `subtext`
  bold and the second line in `muted`.
- Group headers `─ proj ─────` when agents come from 2+ spaces (`jonggrang:`
  prefix stripped).
- Sorting: **grouped** (default) puts blocked first, then snapshot order.
  **priority** sorts blocked > done > working > idle, then most recent change.
- Click focuses the agent's pane. Right-click opens the pane menu.
- candi shows no role, task, context % or unread count here, and parity keeps
  it that way. Those live in the Board's agents panel and in a hover card on
  the row (`HoverCard`: role, harness, task, context meter).

### 4.4 Tab bar

- Only the focused workspace's tabs. Each is a `Tab` with 4pt gaps, min width
  64pt, content centred: `badge label` (+ ` Z` when zoomed).
- Active tab: `primary` fill, `primary-foreground` text. Inactive: `surface0`
  fill, `overlay1` text for custom labels, `muted` for generated ones.
- Badges (worst agent status in the tab): `●` working (yellow), `!` blocked
  (red, bold), `○` idle, `✓` done (green).
- `+` after the last tab opens the new-tab kind chooser. On overflow, `<` `>`
  scroll buttons and `…` markers appear, and the strip keeps the focused tab
  centred. Tabs can be dragged (drop line `accent`). Wheel scrolls tabs.
- Right side: optional zoom / hostname / clock segments in `overlay1`.

### 4.5 Pane grid

- A binary split tree per tab, drawn with nested `ResizablePanelGroup`s.
  Geometry comes from the team layout preset until the API exposes the tree
  (screens.md G2).
- Each pane is a `Terminal` in a 1pt box. The border is `ring`/`accent` for
  the focused pane and `muted` (`overlay0`) for the others. Borders appear
  only with 2+ panes in the tab (candi `pane_borders = auto`). The border
  colour never encodes status.
- **Title on the top border**: ` ● label ` from x+8pt. The label is the program
  title, else the manual name, else the agent name (e.g.
  `worker-1 · claude · t1`). It is `accent` bold when focused, `overlay1`
  otherwise. The status glyph is bold: `●` blocked, `◐` working, `✔` finished
  unseen, `○` idle, none for plain shells.
- Zoom: the focused pane fills the tab, and ` Z` is added to the tab label.
  Scrollbar: thin, inside the right edge.
- Drag a split handle to resize. Double-click selects a word. Right-click
  opens the pane menu.

### 4.6 Hint bar

- Background `panel_bg`. Left: mode badge + hints (key in `accent` bold, label
  in `overlay1`, 2 spaces apart). Middle: agent summary. Right:
  `jonggrang <app version>`. Items in the middle and right are separated by
  ` │ ` in `surface1`. Lowest-priority items drop whole; the bar never wraps.
- Hints verbatim:
  - **NORMAL**: `ctrl+b prefix`, `ctrl+b ? keys`, `ctrl+b v split`,
    `ctrl+b w workspaces`, `ctrl+b q detach`, `right-click menu`.
  - **PREFIX**: `v split→`, `- split↓`, `x close`, `z zoom`, `c tab`,
    `n/p tabs`, `w ws`, `hjkl focus`, `g find`, `r resize`, `[ copy`,
    `b sidebar`, `P rename`, `? keys`, `q detach`, `B blocked`, `a board`,
    `m menu`, `i hide`, `I unhide`, `S sessions`, `esc cancel`.
  - **NAVIGATE**: `esc back`, `↑/↓ workspace`, `enter open`, `? keys`,
    `hjkl pane`, `tab cycle pane`.
  - **RESIZE**: `h/l width`, `j/k height`, `esc done`.
  - **COPY**: `hjkl move`, `v select`, `y copy`, `/ search`, `q exit`.
  - **POPUP**: `esc close`.
- Summary: `3 agents · 1 working · 1 idle · 1 blocked` (+ `· N done`).
  Non-zero counts are bold in their colour. The narrow form is
  `3 agents ◐1 ○1 ●1 ✔1`. Then `3 panes · tab 2/4` (+ ` · zoom`).

### 4.7 Compact (auto_compact)

When the window enters desktop-compact (§2), after a 1s debounce: the sidebar
collapses to 32pt (unless the user toggled it by hand), and the app calls
`compact {action:"on"}` for the project. That hides workers and moves the
board to its own tab, and a Toast says "Compact mode · workers hidden, board
in tab 'board'". On leave it restores both (`compact off`). Nothing else
collapses.

### 4.8 attach --remote differences

The layout is the same. With a remote machine: no machines section in the
sidebar (one endpoint per window), reconnect banners (`Toast`, persistent:
`reconnecting…`), OSC 52 clipboard and link-open from a pane ask first (an
`AlertDialog` with `y copy` / `y open`, `n cancel`), and UI preferences
(sidebar width, split, sort) are stored per (machine, session).

## 5. Desktop screens inside tabs (native replacements for the TUIs)

### 5.1 Board tab (`jonggrang board`)

```
┌ JONGGRANG  todo-api  /work/todo-api                                     candi offline ┐
│ ███░░░░░░░ 1/7  ✔ 1 done  ◐ 1 running  ● 1 claimed  ◇ 1 approval  ✖ 1 attention  ○ 2 │
│ ⚠ deadlock t3→t5→t3 · woke 2m                                    (banner, optional)   │
├─ TASKS ──────────────────────── 7 ─┬╭ t2 · GET /todos endpoint ─────────────────────╮─┤
│▍◐ t2  GET /todos endpoint worker-1 ⤷t1│◐ running  worker-1 · 2m ago                    │
│ ✖ t4  Validation errors   —        ⤷t1│role    worker                                  │
│ ◇ t7  OpenAPI schema      worker-2 ⤷t2│deps    ✔ t1                                    │
├─ AGENTS ─────────────────────── 4 ─┤│paths   src/t2/**  test/t2/**                   │
│ ▸ lead     claude idle    —  ▰▰▱▱ 21%│leases  2 held                                  │
│ ● worker-2 pi     working t3 ▰▰▰▰ 88%│gate    cargo test t2                           │
├─ LINK ──────────────── 1 unread ─┤  │history 10m task.claimed worker-1               │
│  4m lead → worker-1  Use the shared…  ╰────────────────────────────────────────────────╯
├─ RECENT ───────────────────────────┤
│ 15m task.done   t1 worker-1  commit=4f2a9c1                                           │
│ j/k sel  ⏎ jump  d diff  f files  D diffs  r retry  b block  l links  m mem  ? help   │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- Header: ` JONGGRANG ` badge (`primary`), project, root (`muted`), alert
  right. A `Progress` bar (`accent`, `ok` when finished) + `done/total` +
  per-status counts (glyph + N + label at >= 720pt).
- Body >= 800pt: left 58% (sections TASKS, AGENTS, LINK, RECENT with
  `── TITLE ── right ──` headings) and right 42% detail `Card`. Narrower: one
  column plus a 2-line strip under the task list.
- TASKS: `DataTable` in board order (no lanes, no filters, as the TUI),
  columns: selection bar `▍`, glyph, id (bold), title (`lease:tN` / `⏳tN`
  prefixes in `warn`), assignee (`accent2`, from 352pt), deps `⤷t1,t2`
  coloured by dep status (from 448pt).
- Detail: status line, waiting, role, deps, goal (TextView), paths (leased in
  `ok`), leases, touched, gate (`accent`), commit, review lanes, note or
  failure output, history.
- AGENTS: marker, name, harness pill, status, task, context meter, tokens,
  usage, last seen, stuck / exited hints.
- Keys (board-local, active when the Board tab is focused): `j/k` select,
  `[ ]` agent, `⏎` focus the assignee's pane, `d` the task's changes (opens
  the Changes tab), `f` files, `D` uncommitted, `r` retry, `b` block, `R`
  revert (done tasks), `m` memory, `l` link pager, `a` add agent, `x` stop
  agent, `n` rename, `y` cycle layout, `h` hide pane, `o` agent menu, `?`
  help.
- **Additions** the TUI doesn't have (because the API offers them): on
  approval rows, **Approve** / **Reject…** buttons (`review_approve` /
  `review_reject`); **Cancel** (`task_cancel`); **Add task** (`+`,
  `task_add` form). They sit in the detail card footer, never in the hint
  bar, so the attach muscle memory is unchanged.

### 5.2 Files tab (`jonggrang files`)

A header `Tabs`: `1 Files`, `2 Uncommitted`, `3 Git`, `4 Changes`,
`5 Issues`, then the repo name `· branch`, with `N changed` (`warn`) or
`clean` on the right. Body: left list (width/4, 192–320pt; 2/5 for
Changes/Issues), separator, right viewer. Below 720pt only the focused pane
shows.

- Files: `Tree` (`▾`/`▸`, folders `info` bold, status tags `M A U D`) +
  viewer (`Editor` read-only with a gutter change bar `▎`, or `TextView`
  markdown; `m` toggles). `ctrl+P` finder = `Command`.
- Uncommitted: list ` M name  dir/` + `DiffView` (unified; `s` split).
  Empty: "No uncommitted changes. Recent task commits are in the changes tab
  (4)."
- Git: left panels Status / Files / Branches / Stash / Log (`Accordion`-like
  stacked panels, the focused one grows), right preview. Log graph with ref
  chips and an agent chip `⚙ t3 worker-1` (`review`). Mostly ⛔ (screens.md
  G6). v1 shows Status + Files from `diff` and the per-task commits only.
- Changes: left `task commits N` list (` ● Uncommitted` pinned, then
  ` tN title agent  +A −R age`), right `DiffView` with a commit preamble.
- Keys kept: `1-5`, `Tab`, `j/k`, `⏎`, `/`, `n/N`, `]/[` file, `w` wrap, `s`
  split, `f` file list, `?`, `q` closes the tab.
- Git write actions (stage, commit, push, checkout, stash) are **not**
  offered: there is no API, and the app is not a git client.

### 5.3 Remaining overlays and keys

See §5.6 (overlays) and §5.7 (keybindings).
### 5.6 Overlays (candi `overlays.rs` → native)

Shared rules, kept from candi: overlays open centred unless anchored; the
content behind is dimmed (scrim `crust` 40%) **except** for the navigator,
context menus and the global menu; click outside closes (except the MCP call
confirm); highlighted row = `primary` fill + `primary-foreground` bold;
every overlay is `popover` (`mantle`) with a 1pt `ring` border and
`--radius`. Titles sit in the header as candi's ` Title ` on the top border.
Menus have **no shortcut letters**: ↑/↓ (j/k where candi allows), ↵, hover +
click. Dialog-specific letter keys (sessions `s`/`d`/`r`, activity `r`, help
`/`) are kept exactly.

| candi overlay | Trigger | NSH widget | Notes |
|---|---|---|---|
| Global menu (launcher) | click `menu` in sidebar footer | `Menu` anchored to the footer button, opens upward | items verbatim: `settings`, `keybinds`, `reload config`, `sessions…`, `activity…`, `MCP servers…`, `detach`. In the app `reload config` → reload theme/settings; `detach` → disconnect from machine; `MCP servers…` hidden (host-local feature). Update badge ` ●` on settings. |
| Pane context menu | right-click pane, `ctrl+b m`, `shift+F10`, Menu key | `ContextMenu` (+ `Submenu` for `Move to tab ▸`, `Hidden agents ▸`) | items in candi order: Send to lead… · Rename pane · Clear pane name · Swap with focused pane · Split right · Split down · Zoom · Move to tab ▸ · (right-click passthrough toggle — omitted, no mouse passthrough) · Close pane · Show/Hide board · Restart pane · Restart pane (resume chat) · Rename agent… · Stop agent · Hide agent pane · Hidden agents ▸ · Add worker (claude) · Add worker (pi). Items without an API are hidden (screens.md). |
| Tab context menu | right-click tab | `ContextMenu` | `New tab`, `Rename`, `Close` |
| Space context menu | right-click workspace row | `ContextMenu` | `Rename`, `Close`, `New branch…`, `Expand`/`Collapse`, `Hide board`/`Show board`, `Reset layout…`, `Apply team config…`, `Restart agents…`, `Move to session…`, `Sessions…` |
| Restart agents… / Move to session… | from space menu | `AlertDialog` with option list | texts verbatim: `Idle agents only (safe)`, `All agents — N are working and lose their current context`, `Cancel`; `● name` / `○ name (stopped)`, `New session…` |
| New tab kind chooser | `ctrl+b c` inside a project, tab bar `+` | `Menu` | `Shell`, `Files`, `Git`, `Board`, `Changes`, `Issues` — Shell → `tab_create`; the others open the **native** Board / Files / Git / Changes screens as app tabs (§5.1–5.2) |
| Activity | `ctrl+b t`, `activity…` | `Dialog` + `List` | row `{icon} {status}  {name}  {space › tab}  {detail}`; icons `!` blocked, `✗` error, `●` working, `✓` done; sort blocked → unseen error → working → unseen done; info line `nothing needs you: no pane is blocked, working or finished unseen`; footer hint ` ↵ focus pane · r refresh · esc close`; re-reads every 2s |
| Sessions | `ctrl+b S`, `sessions…`, space menu | `Dialog` + `DataTable` (columns session, spaces, panes, team) + detail line | rows ` ● name ◂ here  2  7  demo 5 ag 13/20`; fold row `○ N stopped…`; hint ` ↵ jump · s stop · d remove · r refresh · esc close`; stop/remove confirms verbatim (`Stop session X?` / `Every pane in it exits (agents too); its layout is kept.`) |
| Go to (navigator) | `ctrl+b g` | `Command` with a `Tree` body | placeholder `/ search agents and terminals`, count `N terminals`; tree machine → workspace (branch right) → panes `├─ ` `└─ `, `◆` current, dots `●` blocked `◐` working `✔` done `○` idle `·` unknown; filters `b w i d`, `a` clears; `←/→` workspace; footer: selected `ws / tab / pane_id` + cwd |
| Help cheat-sheet | `ctrl+b ?`, `keybinds` | `Dialog` 640×680pt + `Scroll` | sections `PREFIX COMMANDS` (press ctrl+b, then), `DIRECT SHORTCUTS` (no prefix needed), `MODES & MOUSE`; keys in `review` (mauve) bold, labels `text`; `/` filters; ` no matching keybinds` |
| Open project picker | `ctrl+b N`, sidebar ` new` | `Command`-style `Dialog` 576pt wide | `Open project`, `filter` input, `Recent` list with right-aligned `running` / `running in session X` (`ok`), fixed rows `Browse folder…`, `New project…`, `Clone from git…`, `Empty shell`; hint `↑↓ move  ↵ open  esc cancel`; sub-views Browse (path), New (name/in), Clone (`Repository URL or owner/repo`), confirm switch (`X is already running in session S. Open it?` · `↵ switch to that session  m move it here  esc cancel`) |
| Rename / text prompt | rename actions | `Dialog` 448pt | titles verbatim (`rename workspace`, `rename tab`, `rename pane`, `rename agent`, `new tab`, `send to lead: comment`, …); buttons `↵ save` (primary), `^c clear`, `esc cancel` |
| Confirm | destructive actions, control-mode confirms | `AlertDialog`, `destructive` border/title | buttons `↵ confirm` (destructive), `esc cancel`; team plan adds `n apply now` (`warn`) |
| Settings | `ctrl+b s`, `settings` | `Dialog` with `Tabs`: Theme, Indicators, Sound, Toast, Integrations, Team | app-local settings + `team_get`/`team_set` on the Team tab |
| Onboarding | first launch | `Dialog` | candi copy adapted: `ctrl+b enters prefix mode · ? shows keybinds and settings` |
| Control-mode confirm pending | any confirm-gated tool | `Toast` (persistent) | `Waiting for confirm on <host>…` — the confirm itself appears in candi on the host |

### 5.7 Keybindings (desktop, and tablet with a hardware keyboard)

The app keeps candi's **ctrl+b prefix** set exactly (defaults from
`candi/src/config/model.rs:1297-1384`, `docs/keybindings.md`), so muscle
memory carries over from `jonggrang attach`. On macOS `cmd` equivalents are
added for platform conventions (marked †); they never replace the prefix keys.

Prefix mode: pressing `ctrl+b` shows the hint bar in prefix state
(`PREFIX` badge in `primary`); the next key runs the action; any unbound key
or `esc` ends prefix mode. `ctrl+b ctrl+b` sends a literal ctrl+b to the pane
(`pane_keys ["ctrl+b"]`).

| `ctrl+b` then | Action | Native |
|---|---|---|
| `?` | cheat-sheet | Help dialog (also `cmd+/` †) |
| `s` | settings | Settings dialog (also `cmd+,` †) |
| `N` | new workspace → project picker | Open project dialog (also `cmd+shift+N` †) |
| `G` | new worktree | Branch dialog → `branch {action:create}` |
| `W` / `D` | rename / close workspace | rename ⛔ (no API) / `workspace_close` (confirm) |
| `w` | workspace navigation mode | focus moves to sidebar list; ↑↓ ↵ 1-9 esc |
| `g` | Go to navigator | Command (also `cmd+K` / `cmd+P` †) |
| `q` | detach | disconnect from machine |
| `R` | reload config | reload app settings/theme |
| `o` | jump to notification target | focus the pane of the latest toast |
| `B` | next blocked agent | focus next needs-you pane |
| `a` / `A` | show board / toggle board | focus Board tab / `board_show`·`board_hide` |
| `i` / `I` | hide agent pane / pick hidden agent | app-side hide / Hidden agents submenu |
| `y` | send copied text to the lead | `agent_prompt {agent: lead}` with selection, via the `send to lead: comment` prompt |
| `m` | pane menu | ContextMenu at focused pane (also `shift+F10`, Menu key, no prefix) |
| `S` | sessions | Sessions dialog |
| `t` | activity | Activity dialog |
| `c` | new tab (kind chooser in a project) | Menu (also `cmd+T` †) |
| `T` | rename tab | ⛔ no API (hidden) |
| `n` / `p` | next / previous tab | `tab_focus` (also `ctrl+tab` / `ctrl+shift+tab`) |
| `1`…`9` | switch tab | `tab_focus` (also `cmd+1..9` †) |
| `X` | close tab | `tab_close` (confirm if shell/board) (also `cmd+W` † on a tab with no focused pane) |
| `P` | rename pane | app-side pane name |
| `e` | edit scrollback in `$EDITOR` | opens scrollback (`pane_read lines:2000`) in a read-only Editor sheet |
| `[` | copy mode | Terminal selection mode (vi keys inside the Terminal widget) |
| `h j k l` | focus pane left/down/up/right | `pane_focus` by geometry (also `cmd+alt+arrows` †) |
| `H J K L` | swap pane | ⛔ no API (hidden) |
| `tab` / `shift+tab` | cycle pane | `pane_focus` |
| `v` / `-` | split right / down | `pane_split {direction}` (also `cmd+D` / `cmd+shift+D` †) |
| `x` | close pane | `pane_close` (confirm if not agent) |
| `z` | zoom | `pane_zoom` toggle + local zoom (also `cmd+shift+enter` †) |
| `r` | resize mode | keyboard resize of the focused split (app-side): `h l` narrower/wider, `j k` taller/shorter, `esc` |
| `b` | toggle sidebar | collapse/expand left sidebar (also `cmd+B` †) |
| `ctrl+b` | literal ctrl+b to pane | `pane_keys` |
| `esc` | cancel prefix | |

Direct keys (no prefix):

| Key | Action |
|---|---|
| `alt+←` / `alt+→` | previous / next tab (`ctrl+←/→` stay with the pane) |
| `shift+F10`, Menu | pane menu |
| `ctrl+v` | paste (text; images ⛔ no upload, G11) |
| `PgUp` / `PgDn` | scroll the pane's scrollback |
| Navigate mode | `↑ ↓` workspace list, `h j k l` focus, `tab` cycle, `↵` open, `1..9` workspace, `esc` back |
| Resize mode | `h l` / `j k`, `esc` done |
| Copy mode | vi-style (keybindings.md copy-mode table): `h j k l w b e 0 $ g G v V y /` `n N` `esc q` |

Mouse (cheat-sheet "MODES & MOUSE" + `mouse.rs`):

| Gesture | Action |
|---|---|
| click | focus pane, switch workspace / tab / agent |
| drag split border | resize panes (ResizablePanel handle; app-side, G10) |
| drag sidebar divider | sidebar width; double-click resets |
| drag section divider | split workspaces / agents sections |
| drag tab / workspace row | reorder (app-side; tab order ⛔ G10) |
| right-click | context menu: agent row → space row → tab → pane, in that hit order |
| wheel over tab bar | previous / next tab |
| wheel over a list | scroll it |
| wheel over a pane | scroll its scrollback (3 lines) |
| double-click in pane | select word |
| shift+drag in pane | force app selection |

Inside overlays: `esc` close, `↑↓` (and `j k` where candi allows: global menu,
activity, sessions, navigator, help), `↵` choose, `/` search (navigator,
help), dialog letters as listed in §5.6.

## 6. Mobile (< 640pt)

Model: Rex's iPhone app and herdr mobile. The phone is a **remote control for
agents**, not a tiling terminal: one agent at a time, full screen, with the
inbox as home. Bottom tabs (Tabs, bottom placement), each tab its own NavStack:

```
┌─────────────────────────────┐
│ ...                         │
├─────────────────────────────┤
│  ⬤Inbox   ▦Board  ▤Files  ⌂Machines │
└─────────────────────────────┘
```

Badges on tabs: Inbox shows the needs-you count (`error` pill); Board shows the
approval count (`review` pill).

### 6.1 Inbox (home)

Every agent on every paired machine, one List, sorted **needs-you > working >
done > idle**, then by most recent change. Section headers per bucket
(sticky). Pull down: Go-to-anything. Machine filter chip row on top when more
than one machine is paired.

```
┌─────────────────────────────┐
│ Inbox                  ⌕  ⋯ │  ← NavPage title, search = Go-to-anything
│ [All] [mbp] [build-box]     │  ← machine chips (ToggleGroup)
├─────────────────────────────┤
│ NEEDS YOU · 2               │
│ ● worker-3 · app       2m  •│  ← red ●, unread dot
│   allow rm -rf build/? (y/n)│  ← blocked reason / last line
│ ✖ reviewer · app       5m  •│
│   gate failed: login-form   │
│ WORKING · 3                 │
│ ⠹ lead · app           now  │
│   planning next batch… 38%  │  ← context meter inline
│ ⠹ worker-1 · api       1m   │
│   cargo test -p jg-mcp      │
│ DONE · 1                    │
│ ✔ worker-2 · app       9m  •│
│   t4 done: design spec      │
│ IDLE · 1                    │
│ ○ worker-4 · app      22m   │
├─────────────────────────────┤
│ ⬤Inbox²  ▦Board¹ ▤Files ⌂Mach│
└─────────────────────────────┘
```

Row (72pt, two lines): status glyph (colour per tokens.md §6), agent name
(`--agent-name`), `· project`, machine name when filter is "All", age (right),
unread dot. Line 2: blocked reason, gate failure, or last output line
(mono, `muted`, one line, ellipsized).

Swipe actions (List row swipe):

| Gesture | Action |
|---|---|
| swipe right (short) | mark read / unread |
| swipe right (long) | pin to top (pinned rows sit above all buckets) |
| swipe left (short) | **Esc** to the agent (`pane_keys esc`) — interrupt |
| swipe left (long) / second button | **Approve** when the agent's task is in approval, else **Prompt…** (opens compose) |
| long press | ContextMenu (sheet on phone): Prompt…, Restart, Stop, Open task, Copy pane id |

Banner (in-app Toast, top): "worker-3 needs you" / "worker-2 finished", tap to
open the pane. Same sound/haptic rules as candi toasts.

Empty state: "No agents yet" + button "Pair a machine" → Machines/pair.
First launch with no machines: pairing screen (6.6) directly, plus "Try the
demo" (a fake store) like herdr.

### 6.2 Live pane (full screen)

Tap a row → push a NavPage with the agent's pane, full screen.

```
┌─────────────────────────────┐
│ ‹ Inbox  ⠹ worker-1  ▦  ⋯  │  ← header; ▦ = pane map; swipe header ←/→ = prev/next pane in tab
│ login-form · running · 38%  │  ← task, status, context
├─────────────────────────────┤
│ $ cargo test                │
│    Compiling app v0.1.0     │
│ test result: ok. 12 passed  │  ← Terminal (mono 12pt), pinch = font size
│ ❯ _                         │
│                             │
├─────────────────────────────┤
│ Esc Ctrl Tab ← ↑ ↓ → ⎘  ✎  │  ← key bar (InputAccessoryView), ✎ = compose
├─────────────────────────────┤
│        (system keyboard)    │
└─────────────────────────────┘
```

- Tap the terminal: opens the keyboard; typed text goes to the pane (batched,
  `pane_send enter:false` + `pane_keys enter` on Return).
- Key bar (44pt keys, haptic): `Esc`, `Ctrl` (sticky modifier: next key is
  sent as `ctrl+<key>`), `Tab`, `←` `↑` `↓` `→`, `⎘` paste, `✎` compose. Long
  press `Ctrl` → quick row `^C ^D ^Z ^L ^R`. Configurable order (Settings), as
  Rex's Key Bar Layout.
- Swipe the **header** left/right: previous/next pane of the same tab (herdr).
  A page dot row under the title shows position.
- `▦` pane map: a Sheet with the tab's panes drawn as a mini grid (live
  thumbnails at 1 Hz), tap to jump; tabs of the workspace as a horizontal
  Carousel above it.
- `⋯` menu: Restart agent, Stop agent, Zoom on host, Split (new shell),
  Open task, Copy screen, Font size.
- Watching never resizes the host pane.

Compose sheet (`✎`, Sheet from bottom, detents half/full):

```
┌─────────────────────────────┐
│ Prompt worker-1      Send ▶ │
├─────────────────────────────┤
│ Multi-line text …           │
│                             │
├─────────────────────────────┤
│ 🎤 dictate   📷 photo  📎 file│  ← photo/file hidden until upload exists (screens.md G11)
└─────────────────────────────┘
```

Sends as one paste then Enter (`agent_prompt` for agents — delivered when the
agent is idle; `pane_send` for shells, with the host confirm).

### 6.3 Board

NavStack. Task List grouped by status with section headers in this order:
approval, review/blocked, running/claimed/waiting, ready, queued, done
(collapsed), cancelled (collapsed). Header card: project picker, progress bar,
counts.

```
┌─────────────────────────────┐
│ app ▾            ▓▓▓▓▓░░ 5/8│
├─────────────────────────────┤
│ AWAITING APPROVAL · 1       │
│ ◇ login-form   worker-1   › │
│ FAILED / BLOCKED · 1        │
│ ✖ api-client   worker-3   › │
│ RUNNING · 2                 │
│ ◐ design-spec  worker-2   › │
│ ● sdk-bridge   worker-1   › │
│ READY · 1  QUEUED · 1       │
│ ○ release      —          › │
│ ▸ DONE · 3                  │
├─────────────────────────────┤
│ Inbox  ▦Board  Files  Mach  │
└─────────────────────────────┘
```

Tap → task detail Sheet (full detent): title, status glyph, assignee, goal
(TextView markdown), paths, deps (tappable), gate command, note, leases,
timeline (from `report`), "Changes" (DiffView of `diff {task}`, unified on
phone). Sheet footer buttons by status: approval → Approve / Reject (reason
input); review/blocked → Retry / Cancel; done → Revert (dry run first);
running → Open agent. `+` in the nav bar → Add task sheet (form).

Segmented control at the top of Board switches Tasks / Agents / Leases /
Memory.

### 6.4 Files

Segments: **Changes** (working tree, `diff`) / **By task** / **Browse**.
Changes: list of changed files with status letters, tap → DiffView (unified).
By task: task list → that task's changeset. Browse: Tree (partial, see
screens.md G5) + "Open path…" → read-only Editor / markdown TextView.

### 6.5 Machines

List of paired machines: connection glyph, name, mode badge, last seen,
projects (running count). Tap → machine page: projects with Start/Stop team,
sessions, workspaces (tap → opens the desktop-like Navigator tree), pairing
info (expiry), Forget. `+` → pair.

### 6.6 Pairing

```
┌─────────────────────────────┐
│ Pair a machine              │
├─────────────────────────────┤
│  ┌───────────────────────┐  │
│  │                       │  │
│  │   camera viewfinder   │  │  ← scans the jonggrang://pair QR printed
│  │                       │  │     by `jonggrang tunnel pair` on the host
│  └───────────────────────┘  │
│  or paste a ticket          │
│  [ jgt1…               ]    │
│  Code [ABCD]-[EFGH]         │  ← OtpInput, 8 chars
│  Name [ my phone        ]   │
│         [ Pair ]            │
└─────────────────────────────┘
```

Result: "Paired as control until 2027-01-31" or the refusal text
(`pairing code expired`). Code is valid 10 minutes, one use.

### 6.7 Go-to-anything

Pull down on Inbox or tap ⌕: full-screen Command. Searches agents, panes,
tabs, workspaces, projects, tasks and memory across machines; results grouped,
each with its glyph. Recent items first when the query is empty. Shows a tree
overview (machine → workspace → tab → pane) when the query starts with `/`.

## 7. Tablet (640 – 1024pt)

In-between rules (iPad portrait, small laptop windows, foldables):

- Navigation becomes a **SplitView**: left column = Inbox (the mobile Inbox
  list, 320pt), right column = the selected agent's live pane (mobile 6.2
  without the back button). Bottom tabs move into the left column's top as a
  segmented control (Inbox / Board / Files / Machines) — no bottom bar.
- The pane column shows **one pane** plus the pane map button; with a hardware
  keyboard attached and width >= 900pt it may show the tab's panes as the
  desktop grid (read-only geometry fallback, screens.md G2).
- Key bar shows only when no hardware keyboard is attached.
- Sheets become centered Dialogs/popovers (`max-w 560pt`); ContextMenu is a
  real popup menu with a pointer, a sheet on touch.
- Board: two columns — task list left, task detail right (instead of a sheet).
- Files: Tree/changes left, viewer right.
- Desktop keybindings (ctrl+b set) are active whenever a hardware keyboard is
  attached, at any width.
- Landscape phone (< 640pt tall but wide) stays on the mobile layout.

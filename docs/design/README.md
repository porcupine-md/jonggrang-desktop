# Jonggrang native app: UI design spec

Companion files: [tokens.md](tokens.md) (colours, type, spacing, status
glyphs) and [screens.md](screens.md) (the operator API call or event behind
every widget, with ⛔ marking data the API does not provide today).

## 1. Principles

1. **A real desktop app, not a TUI in a window.** On desktop the app is an
   ordinary native macOS / Linux app in the spirit of Rex for Mac and the
   herdr desktop app: a unified title bar and toolbar, a real menu bar, a
   source-list sidebar, a document-style main view, an optional inspector, and
   native tabs, splits, notifications and badges. It does **not** copy the
   candi TUI (`jonggrang attach`): no tmux-style hint bar, no candi
   sidebar/tab-strip layout, no mode badges. People who know attach find the
   same *things* (machines, projects, agents, panes, board, files), not the
   same pixels.
2. **Mouse first, keyboard as an accelerator.** Everything can be reached and
   discovered with the mouse: toolbar buttons, menus, context menus, sidebar
   clicks, drag and drop. Shortcuts are a layer on top. They use the platform
   standards (Cmd on macOS, Ctrl on Linux), appear next to every menu item and
   in tooltips, are listed in a Shortcuts sheet, and can be remapped. candi's
   `ctrl+b` prefix map is an **optional** power-user layer (off by default,
   §5.9).
3. **Native widgets only.** Every surface is an NSH component (`SplitView`,
   `ResizablePanelGroup`, `Tabs`, `Sheet`, `Command`, `Tree`, `DiffView`,
   `Terminal`, `NavStack`, `Toast`, `DataTable`, `Menu`, `ContextMenu`,
   `Popover`, `Dialog`, `AlertDialog`, `List`, `Editor`, `TextView`,
   `TitleBar`, `InputAccessoryView`). The `term` stream (which carries candi's
   own rendered TUI) is never shown. Only a *pane's* content goes into a
   `Terminal` widget.
4. **Agents first, "needs you" first.** The thing a user cares about is which
   agent needs them. The sidebar opens with Inbox (needs you) and Activity,
   counts show as badges on the sidebar, the dock / tray icon and window
   tabs, and notifications bring the user straight to the agent.
5. **The phone is a remote control for agents** (Rex, herdr mobile). The home
   screen is an inbox of agents sorted by who needs you. You work one pane at
   a time, full screen (§6, unchanged).
6. **Status is glyph + colour, never colour alone.** Every surface uses the
   same table (tokens.md §6).
7. **Honest about the API.** A widget whose data is missing is hidden (not
   faked) or degrades as screens.md describes. Device mode decides what is
   shown: `read-only` hides every action, and `control` shows a pending state
   while candi on the host asks the user to confirm.

## 2. Breakpoints

Width in points of the window (desktop) or screen (mobile):

| Class | Width | Layout |
|---|---|---|
| mobile | < 640 | bottom tabs, NavStack per tab, sheets (§6) |
| tablet | 640 – 1023 | sidebar as an overlay, one main view (§7) |
| desktop | >= 1024 | toolbar + sidebar + main view + optional inspector (§4–5) |

Inside desktop the panels give way in a fixed order as the window narrows,
so the main view always keeps at least 560pt:

| Window width | Sidebar | Inspector |
|---|---|---|
| >= 1280 | shown (user width) | shown if toggled on |
| 1024 – 1279 | shown | opens as an overlay panel over the main view (not docked) |
| < 1024 | tablet rules: overlay (§7) | overlay |

A panel the user hid by hand stays hidden at every width. NSH has no `md:`
prefixes for this, so the app computes the class from the window size
(`wide()` helper) and switches layout trees, with a 150ms debounce on resize.

## 3. Navigation model

- **Desktop**: one window shows **all** paired machines (the sidebar groups
  them); File ▸ New Window opens another window with its own selection, so a
  user can keep, for example, a Board on one display and agents on another.
  The hierarchy the user sees is **Machine → Project (team) → Agent / Shell**.
  candi's sessions, workspaces and tabs are host details: they appear only in
  the Machine page, the palette and the inspector, never as the primary
  navigation.
  - Selecting an **agent** or **shell** in the sidebar opens its live pane in
    the main area as a **native tab** (reusing the current tab unless it is
    pinned, like a browser preview tab). Tabs can be split side by side.
  - Selecting **Inbox, Activity, Board, Files, Memory** or a **Machine /
    Project** page opens that full view in the main area (also as a tab).
  - The **inspector** on the right shows details of whatever is selected:
    agent → its task, leases and memory; task → task detail; file → history.
  - **Cmd/Ctrl+K** reaches everything by name.
- **Mobile**: bottom tabs Inbox / Board / Files / Machines, each with its own
  NavStack. Detail opens as a pushed page (live pane) or a Sheet (task detail,
  compose, pane map). Go-to-anything is available from every tab: pull down on
  Inbox, or ⌕.
- **Tablet**: the desktop model with the sidebar as an overlay and one main
  view (§7).
- **Deep links**: `jonggrang://pair?...` (pairing),
  `jonggrang://machine/<id>/pane/<pane_id>` (from notifications),
  `.../task/<id>`, `.../project/<name>/board`. A deep link focuses the
  existing window and opens the target as a tab.

## 4. Desktop shell

### 4.1 Window anatomy

macOS (unified title bar + toolbar, traffic lights inside the toolbar row):

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  ◧  ‹ ›   app › worker-1                ⌕ Search or run…  ⌘K   ◐3 ●1 ◇1   ＋▾  ⊟  ◨  │ ← toolbar 52pt
├──────────────────────┬──────────────────────────────────────────────────────────┬──────────────┤
│ ● Inbox           2  │ ▢ worker-1 ×│ ▢ worker-2 │ ▦ Board · app │ +              │ INSPECTOR    │ ← tab bar 32pt
│ ⟳ Activity           │──────────────────────────────────────────────────────────│              │
│                      │ ● worker-1   claude · lead of app                        │ Task         │
│ MACHINES             │   login-form · blocked: permission · 38% ctx             │ ● login-form │
│ ▾ ● mbp              │                          [Approve] [Prompt…] [⋯]         │ claimed 4m   │
│   ▾ app        5/8   │──────────────────────────────────────────────────────────│ Goal …       │
│     ● worker-1    •  │ > Allow edit to src/lib.rs? (y/n)                        │              │
│     ◐ worker-2       │                                                          │ Leases (2)   │
│     ◇ reviewer       │                                                          │ src/login/** │
│     ○ lead           │                                                          │ tests/login  │
│     ▸ Shells (2)     │       Terminal (pane content only)                       │              │
│   ▸ api        2/3   │                                                          │ Memory (3)   │
│ ▸ ◐ build-box        │                                                          │ ▲ gotcha …   │
│                      │                                                          │              │
│ ＋ Pair machine      │ [ Prompt worker-1…                              ⏎ Send ] │ [Open task]  │ ← composer (optional)
├──────────────────────┴──────────────────────────────────────────────────────────┴──────────────┤
│ ● mbp · control      app · 3 agents · ◐1 ●1 ○1                               5/8 tasks · ◇1   │ ← status bar 22pt (optional, off by default)
└────────────────────────────────────────────────────────────────────────────────────────────────┘
  sidebar 240pt (200–360)          main view (min 560pt)                         inspector 300pt
```

Linux (GTK header bar; no global menu bar, so the menu sits behind ☰):

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ☰  ◧  ‹ ›   app › worker-1           ⌕ Search or run…  Ctrl+K   ◐3 ●1 ◇1   ＋▾  ⊟  ◨   – ▢ × │ ← header bar 46pt
├──────────────────────┬──────────────────────────────────────────────────────────┬──────────────┤
│        (same sidebar, tabs, main view and inspector as macOS)                                 │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Regions, left to right, top to bottom:

- **Toolbar** (§4.2), merged with the title bar.
- **Sidebar** (§4.4): a source list. `ResizablePanel`, 240pt default,
  200–360pt, collapsible to 0 (toolbar ◧, ⌃⌘S on macOS, Ctrl+Shift+B on
  Linux). Drag its edge to resize; double-click the edge resets.
- **Main area** (§4.5): a tab bar (32pt) over the active tab's content, which
  is either an agent/shell view (one pane, or a split of several) or a full
  view (§5).
- **Inspector** (§4.6): `ResizablePanel`, 300pt default, 260–420pt, toggled
  with ◨ / Cmd+Option+I (Ctrl+Alt+I on Linux). Hidden by default on first
  launch, then remembered.
- **Status bar** (§4.7): optional, off by default (View ▸ Show Status Bar).
- **Toasts** float at the top right of the main area; dialogs and the palette
  float centred over the window.

No hint bar is shown. Settings ▸ Keyboard has an optional "Show key hints"
toggle that adds a one-line strip at the bottom of the main area listing the
shortcuts for the focused view (off by default; meant for the ctrl+b layer).

### 4.2 Title bar and toolbar

One row (macOS: `TitleBar` with unified toolbar style, traffic lights at
left; Linux: header bar with window controls at right):

| Item | Behaviour |
|---|---|
| `◧` Toggle sidebar | shows / hides the sidebar (View ▸ Show Sidebar) |
| `‹` `›` Back / Forward | selection history across tabs and views (Go ▸ Back / Forward, Cmd+[ / Cmd+]) |
| Breadcrumb `machine › project › agent` | the current selection; each segment is a `Menu` button listing its siblings (jump to another project/agent). The machine segment is hidden when only one machine is paired. |
| Search field `⌕ Search or run…  ⌘K` | not a real text field: click opens the palette (§5.7) |
| Status pills `◐3 ●1 ◇1` | working / needs you / awaiting approval across all machines (only non-zero shown). Click ● → Inbox, ◇ → Board filtered to approval, ◐ → Activity. Tooltip spells them out. |
| `＋▾` New | split button: click = New Agent… (default action, configurable); arrow = menu New Agent…, New Shell, New Task…, Open Project…, Pair Machine… |
| `⊟` Split | splits the current tab to the right (Option-click: down); disabled on full views |
| `◨` Toggle inspector | shows / hides the inspector |

Mode and connection: a `read-only` or `control` pill appears left of the
status pills when the selected machine is in that mode (`full` shows
nothing). An offline machine shows `○ offline · reconnecting…` there instead.

The toolbar is customizable on macOS (right-click ▸ Customize Toolbar…). The
window title (for Mission Control / the window list) is `agent — project —
Jonggrang`.

### 4.3 Menu bar

macOS: the standard app menu bar. Linux: the same tree behind `☰` in the
header bar (a `Menu` with submenus), and `F10` opens it. Every item shows its
shortcut (macOS glyphs ⌘⌥⇧⌃ on macOS, `Ctrl+Shift+…` text on Linux); every
item with no API behind it is hidden, not disabled. Items that need a
selection are disabled when there is none. In the table, `Cmd` = Ctrl on
Linux (full mapping §5.9).

| Menu | Items (shortcut) |
|---|---|
| **Jonggrang** (macOS app menu; on Linux these go under Help and File) | About Jonggrang · Check for Updates… · Settings… (Cmd+,) · Services · Hide / Hide Others / Show All · Quit (Cmd+Q) |
| **File** | New Agent… (Cmd+T) · New Shell (Cmd+Shift+T) · New Task… (Cmd+Shift+N) · New Window (Cmd+N) · Open Project… (Cmd+O) · Clone Project… · Pair Machine… · — · Close Tab (Cmd+W) · Close Window (Cmd+Shift+W) · — · Export Scrollback… (Cmd+S) |
| **Edit** | Undo / Redo (text fields) · Cut / Copy / Paste (Cmd+X/C/V; paste into a pane sends text) · Paste and Send (Cmd+Shift+V) · Select All (Cmd+A, in a pane: the scrollback) · Find… (Cmd+F, in pane / file / list) · Find Next / Previous (Cmd+G / Cmd+Shift+G) · Clear Scrollback (Cmd+Option+K) · Emoji & Symbols |
| **View** | Show/Hide Sidebar (Cmd+Ctrl+S; Linux Ctrl+Shift+B) · Show/Hide Inspector (Cmd+Option+I) · Show/Hide Status Bar · Show/Hide Composer · — · Inbox (Cmd+Shift+1) · Activity (Cmd+Shift+2) · Board (Cmd+Shift+3) · Files (Cmd+Shift+4) · Memory (Cmd+Shift+5) · — · Split Right (Cmd+D) · Split Down (Cmd+Shift+D) · Close Split (Cmd+Option+W) · Zoom Split (Cmd+Shift+Return) · — · Bigger / Smaller / Actual Size text (Cmd+= / Cmd+- / Cmd+0) · Enter Full Screen (Cmd+Ctrl+F; Linux F11) |
| **Go** | Back / Forward (Cmd+[ / Cmd+]) · Go to Anything… (Cmd+K) · Go to Agent… (Cmd+P) · Next Needing You (Cmd+J) · Next / Previous Tab (Cmd+Shift+] / [, Ctrl+Tab) · Tab 1…9 (Cmd+1…9) · Next / Previous Split (Cmd+Option+→/←) · Next / Previous Agent in Sidebar (Cmd+Option+↓/↑) · Machines ▸ (one item per machine) |
| **Agent** (acts on the selected agent) | Prompt… (Cmd+Return) · Send Esc (Interrupt) (Cmd+.) · Approve Task (Cmd+Shift+A) · Reject Task… · — · Restart Agent · Restart Agent (Resume Chat) · Stop Agent… · Rename Agent… · Hide Agent Pane · Show Hidden Agents ▸ · — · Add Worker ▸ (claude, pi, codex…) · Send Selection to Lead (Cmd+Shift+L) · — · Open Task in Board · Show Changes (Cmd+Shift+C) · Show Memory · Reveal Pane on Host |
| **Window** | Minimize (Cmd+M) · Zoom · Fill / Centre (macOS 15) · Move Tab to New Window · Merge All Windows · Bring All to Front · (list of open windows) |
| **Help** | Search (macOS) · Jonggrang Help · Keyboard Shortcuts (Cmd+/) · What's New · Report an Issue… · Show Logs |

The pane-level, project-level and machine-level actions that candi had in its
global menu and pane menu are spread over these menus and the context menus
(§5.8); none of candi's menu labels are copied verbatim.

### 4.4 Sidebar (source list)

```
┌──────────────────────┐
│ ● Inbox           2  │  ← needs-you count (error pill)
│ ⟳ Activity        •  │  ← unread dot when new events since last viewed
│                      │
│ MACHINES        ＋   │  ← section header, hover shows ＋ (Pair Machine…)
│ ▾ ● mbp      control │  ← machine: connection glyph, name, mode pill if not full
│   ▾ app   5/8 ◇1  ⋯  │  ← project: name, done/total, approval count; hover ⋯ menu
│     ▦ Board          │  ← project views (optional rows, setting "Show project views")
│     ● worker-1    •  │  ← agent: status glyph, name, unread dot
│       login-form     │     second line (setting): task id or blocked reason
│     ◐ worker-2   38% │     context % on hover / when > 60%
│     ◇ reviewer       │
│     ○ lead           │
│     ▸ Shells (2)     │  ← plain shell panes of the project, collapsed group
│   ▸ api   2/3        │
│   ○ docs (stopped)   │  ← known project, team not running: muted, click → project page
│ ▸ ◐ build-box  relay │
│ ○ old-vm   offline   │
│                      │
│ ─────────────────    │
│ ⚙  Settings          │  ← footer (optional) — also in the app menu
└──────────────────────┘
```

- `List`/`Tree` with source-list styling: `--sidebar` background (vibrancy on
  macOS where NSH offers it), 28pt rows, 16pt indent per level, disclosure
  `▸`/`▾`, `text-sm` sans for names. The selected row uses `--sidebar-accent`
  with `--ring` focus outline when the sidebar has keyboard focus.
- **Top section**: **Inbox** (every agent across machines that needs you or
  finished unseen; §5.1) and **Activity** (event feed; §5.2). Their counts are
  the same numbers as the dock badge.
- **Machines section**: machine → project (team) → agents. Agents are
  sorted needs you > working > done (unseen) > idle > hidden, then by name;
  Settings ▸ Sidebar offers "Team order" (lead first, then workers, as the
  team config lists them). A project with no running team shows muted with
  `(stopped)`. Plain shell panes of a project sit in a collapsed `Shells (N)`
  group. Panes that belong to no project (a scratch workspace) sit under the
  machine in `Other shells`.
- **Row content**: status glyph (tokens.md §6, agent table), name in `text`
  (bold when unread), right side: unread dot `•`, or approval pill `◇`, or
  context % when ≥ 60% (`warn`/`error`). A second line is optional (Settings
  ▸ Sidebar ▸ "Show details": task id / blocked reason / last line, `muted`
  mono `text-xs`).
- A **collapsed** machine or project shows the most urgent status of its
  children as its glyph and the needs-you count as a pill.
- **Click** an agent/shell: opens its pane in the main area (preview tab).
  **Double-click**: opens it in a pinned tab. **Cmd-click**: opens it in a
  new tab. **Option-click**: opens it as a split right of the current tab.
  **Drag** a row onto the main area: drop zones for tab / split left / right /
  top / bottom (§4.5). Click a project: its project page (§5.6). Click a
  machine: its machine page.
- **Right-click**: context menu for the row (§5.8).
- **Keyboard** when the sidebar has focus (Cmd+Option+0 / Ctrl+Alt+0 focuses
  it): ↑↓ move, ←→ collapse / expand, Return opens, Space quick-look
  (inspector), type-to-select by name.
- **Collapsible**: hidden entirely (◧, View menu, shortcut, or drag the edge
  past 120pt). There is no icon-only rail on desktop; the toolbar status
  pills cover "needs you" while it is hidden.
- **Edit mode**: drag to reorder machines and projects (app-side order,
  persisted per user). Agents keep the sort rule.

### 4.5 Main area: tabs, agent view, splits

**Tab bar** (32pt, native-looking tabs like a browser/Finder):

- One tab per open item: agent, shell, or full view (Inbox, Activity, Board ·
  project, Files · project, Memory · project, Machine, Project). Label: icon or
  status glyph + name (`● worker-1`, `▦ Board · app`), close `×` on hover.
  A *preview* tab (opened by a single click in the sidebar) has an italic
  label and is replaced by the next single click; any interaction (typing,
  scrolling up, splitting) pins it.
- Unread / needs-you: the tab's glyph updates live; a tab whose agent needs
  you shows a red `●` even when not active.
- `+` at the end opens the New menu (same as toolbar `＋▾`). Drag to reorder;
  drag a tab out of the window to open it in a new window; drag between
  windows to move it. Double-click empty strip space = New Agent…. Overflow:
  tabs shrink to 120pt min, then a `»` menu lists the rest.
- Right-click a tab: Close, Close Others, Close Tabs to the Right, Pin / Unpin,
  Move to New Window, Split Right with…, Copy Link.
- With only one tab open the tab bar hides, unless Settings ▸ "Always show
  tab bar" is on.

**Agent view** (the content of an agent or shell tab), document-style:

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ● worker-1   claude · worker · app on mbp                  [⋯]          │ ← header 56pt
│   login-form — Build the login form · blocked: permission  38% ▰▰▱▱     │
│                              [ Approve ] [ Prompt… ] [ Esc ] [ ⊟ ]       │ ← actions, right-aligned
├──────────────────────────────────────────────────────────────────────────┤
│ ┌ needs you ───────────────────────────────────────────────────────────┐ │
│ │ ● Allow edit to src/lib.rs?            [ Yes (y) ] [ No (n) ]        │ │ ← callout when blocked
│ └──────────────────────────────────────────────────────────────────────┘ │   (G3: kind/msg; fallback "needs input")
│ $ cargo test                                                             │
│    Compiling app v0.1.0                                                  │
│ > Allow edit to src/lib.rs? (y/n)                                        │ ← Terminal, pane content only
│                                                                          │
│                                                                          │
├──────────────────────────────────────────────────────────────────────────┤
│ ✎ Prompt worker-1…                                   📎   ⏎ Send        │ ← composer (optional, View menu)
└──────────────────────────────────────────────────────────────────────────┘
```

- **Header**: status glyph, agent name (`text-lg` semibold), harness pill,
  role, `project on machine` (`muted`). Line 2: task id and title (click →
  inspector / Board), status phrase (`working`, `blocked: permission`, `done
  · not yet seen`, `idle`), context meter. Shells show the title and cwd
  instead.
- **Actions** (buttons, right): contextual primary action first: **Approve**
  when the agent's task is in approval, **Yes / No** in the callout when it
  is blocked on a permission, **Prompt…** otherwise; then **Esc** (interrupt,
  `pane_keys esc`), **⊟** split, and **⋯** (the agent context menu, §5.8).
  Read-only mode hides all of them.
- **Terminal**: the pane content in a `Terminal` widget with 12pt padding,
  no border, `--background`. Click to focus; typed keys go to the pane
  (shells confirm in control mode). Cmd+F searches the scrollback inline
  (find bar under the header). Selection copies with Cmd+C; Cmd+C with no
  selection does nothing (Ctrl+C goes to the pane on Linux only when there is
  no selection, else copies — Settings ▸ Keyboard can swap this).
  Right-click inside: Copy, Paste, Send Selection to Lead, Search Web, Clear,
  Export Scrollback…. Watching never resizes the host pane.
- **Composer** (optional, on by default for agents, off for shells): a
  multi-line field that sends one paste then Enter (`agent_prompt` for agents,
  delivered when idle; `pane_send` for shells). Return sends, Shift+Return is
  a newline. Attachments 📎 hidden until upload exists (G11).

**Splits**: a tab can hold several panes side by side (horizontal or
vertical, nested), drawn with `ResizablePanelGroup` and 1pt `--border`
dividers with a 6pt hit area. Each split has its own compact header (one line:
glyph, name, task, `⋯`, `×`); the focused split has a 2pt `--ring` top edge.
Splits are **app-side layouts** of independent panes: the app does not
mirror candi's split tree (G2), and splitting never changes the host layout,
except **New Shell in split** which creates a host pane with `pane_split`.

- Create a split: toolbar ⊟, View ▸ Split Right/Down, Cmd+D / Cmd+Shift+D
  (the new split opens the palette to pick an agent/shell), or **drag** a
  sidebar row or a tab onto the content: a translucent `--primary` 20% drop
  zone shows the half it will take (left / right / top / bottom; centre =
  replace / new tab).
- Close a split: `×` in its header, Cmd+Option+W. Zoom a split to fill the
  tab: double-click its header, Cmd+Shift+Return.
- Layout memory: each tab's split layout is saved per window and restored on
  relaunch.

### 4.6 Inspector

A right-hand panel with details for the current selection. Header: a
segmented control whose segments depend on what is selected. Sections are
collapsible `Accordion`s.

```
┌──────────────────────────┐
│ [Task] [Agent] [Memory]  │
├──────────────────────────┤
│ ▾ Task                   │
│ ● login-form   claimed   │
│ Build the login form     │
│ assignee  worker-1       │
│ deps      ✔ api-client   │
│ gate      npm test login │
│ Goal                     │
│ Add a login form with …  │
│ [Open in Board] [Diff]   │
│ ▾ Leases (2)             │
│ src/login/**   held      │
│ tests/login/** held      │
│ ▾ Changes (3 files)      │
│ M src/login/Form.tsx +40 │
│ A tests/login/form.test  │
│ ▾ Messages (1 unread)    │
│ lead → worker-1 4m       │
│ "use the shared …"       │
└──────────────────────────┘
```

| Selection | Segments and content |
|---|---|
| agent | **Task** (current task: status, title, deps, gate, goal, Open in Board, Diff), **Agent** (role, harness, status since, context meter, tokens / usage, pane id, workspace › tab on host, Restart / Stop), **Leases** (globs held, other tasks waiting), **Memory** (nodes whose `about` matches the task's paths) |
| shell | **Pane** (title, cwd, pane id, host location), **Project** |
| task (Board) | the task detail (§5.3) |
| file (Files) | **File** (path, status, size), **History** (tasks that touched it, from `report`), **Memory** (nodes about this path) |
| project | team status summary, agents, open approvals |
| nothing | "No selection" |

The inspector follows the focused split. It can be pinned (📌) to keep
showing one agent while the main area changes.

### 4.7 Status bar (optional)

Off by default (View ▸ Show Status Bar). 22pt, `--card` background,
`text-xs`: left: selected machine connection glyph + name + mode; middle:
current project `N agents · ◐ ● ○` counts; right: `done/total tasks · ◇N
approval`, and a `⟳ reconnecting…` item when a machine is reconnecting. Every
item is clickable (jumps to the matching view). It never shows key hints.

### 4.8 Notifications, toasts and badges

| Trigger (screens.md §1.7) | In-app (window focused) | System notification (window unfocused or hidden) |
|---|---|---|
| agent needs you (blocked / permission / question) | `Toast` top-right, red ●, actions **Open** / **Approve** or **Yes/No** when known | yes, with actions Open / Esc; sound per Settings ▸ Notifications |
| agent done (unseen) | `Toast` ✔, **Open** | yes (setting, default on) |
| task awaiting approval | `Toast` ◇, **Approve** / **Review** | yes, action Approve |
| gate failed / rejected / stuck | `Toast` ✖ / ⚠, **Open task** | yes |
| all tasks done | `Toast` ✔ "app: all 8 tasks done" | yes |
| machine offline / reconnecting | persistent `Toast` with **Retry** | only after 30s offline |
| control-mode confirm pending | persistent `Toast` `Waiting for confirm on mbp…` | no |

- No toast for the agent that is already visible in the focused window.
- Toasts stack (max 3, newest on top), auto-dismiss after 6s except
  persistent ones, pause on hover, and each has a ×.
- Clicking a system notification focuses the window and opens the agent as a
  tab (deep link).
- **Badges**: the macOS dock icon and the Linux tray icon / launcher
  (`com.canonical.Unity.LauncherEntry` count where supported) show the
  needs-you count. A tray / menu-bar extra (optional, Settings ▸ General ▸
  "Show in menu bar") lists agents needing you with Open buttons and the
  working count, and keeps the app reachable with no window open.
- Do Not Disturb: Settings ▸ Notifications ▸ per-kind toggles and "Only
  needs-you". The OS focus mode is respected.

### 4.9 Machines, windows and remote specifics

- All paired machines appear in one sidebar; there is no per-machine window.
  Each machine connects independently; an offline machine stays listed
  (muted, `○ offline`) with its last known projects.
- Remote panes: OSC 52 clipboard writes and link opens from a pane ask first
  (`AlertDialog`: "worker-1 on build-box wants to copy 24 characters to your
  clipboard" · Copy / Cancel; "open https://…" · Open / Cancel), with a
  per-machine "Always allow" checkbox.
- Preferences that belong to a place (sidebar width, inspector state, tab
  layout) are stored per window; preferences that belong to a machine
  (sort, hidden agents) per (machine, project).
- On launch the app restores windows, tabs and splits; tabs whose agent no
  longer exists show a "worker-3 is gone" placeholder with **Close Tab**.

## 5. Desktop full views

Full views open in the main area as tabs. Each has a view header (title,
scope picker, view-level actions) in place of the agent header. Every action
in a view is also in a menu or context menu; the single-letter keys of the
old TUIs are **not** carried over (the optional ctrl+b layer, §5.9, maps its
own keys to the same actions).

### 5.1 Inbox

All agents on all machines that need you, failed, or finished unseen, plus a
"recent" tail. Opens from the sidebar top row, the toolbar ● pill, Cmd+Shift+1.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Inbox                                  [All machines ▾] [Needs you ▾]  ✓ All │ ← header: filters, Mark all read
├──────────────────────────────────────────────────────────────────────────────┤
│ NEEDS YOU · 2                                                                │
│ ● worker-3   app · mbp        blocked: allow rm -rf build/?   2m  [Yes][No] │
│ ✖ reviewer   app · mbp        gate failed: login-form         5m  [Open]    │
│ AWAITING APPROVAL · 1                                                        │
│ ◇ login-form worker-1 · app   ready for review                 6m [Approve] │
│ DONE · 1                                                                     │
│ ✔ worker-2   app · mbp        t4 done: design spec           9m  •          │
│ WORKING · 3                                              (collapsed ▸)       │
└──────────────────────────────────────────────────────────────────────────────┘
```

- `DataTable`-like list, sections sticky. Row: glyph, agent or task, project
  · machine, reason / last line (mono `muted`), age, inline actions on hover
  (always shown for the first row). Click opens the agent (or task) as a tab;
  Space shows it in the inspector.
- Right-click: Open, Open in New Tab, Open as Split, Mark Read / Unread, Pin,
  Prompt…, Esc, Approve / Reject…, Open Task.
- Empty: "Nothing needs you." with the working count below.

### 5.2 Activity

A reverse-chronological feed of what happened: agent status changes, task
events, reviews, commits, link messages. Cmd+Shift+2.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Activity                  [All projects ▾] [Agents ✓ Tasks ✓ Reviews ✓ ...] │
├──────────────────────────────────────────────────────────────────────────────┤
│ TODAY                                                                        │
│ 14:02  ✔ worker-2 finished t4 design-spec · commit 4f2a9c1         app  ›   │
│ 14:01  ◇ login-form awaiting approval (code)                       app  ›   │
│ 13:58  ● worker-3 needs you: permission                            app  ›   │
│ 13:40  ✉ lead → worker-1 "Use the shared fetch helper"             app  ›   │
│ 13:12  ✖ gate failed: api-client (exit 1)                          api  ›   │
│                                   since connect · [Load task history]        │
└──────────────────────────────────────────────────────────────────────────────┘
```

- History is what the app saw since it connected plus `report` task history
  (G8). Click a row → the agent / task / commit diff.

### 5.3 Board

Per project. Opens from the sidebar project ⋯ / project row "Board", toolbar
breadcrumb, Cmd+Shift+3 (current project). Two layouts, switched in the
header: **List** (default) and **Columns** (kanban by status group).

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Board · app ▾     ▓▓▓▓▓▓░░░ 5/8   ✔5 ◐1 ●1 ◇1 ✖0 ○0      [List|Columns] [⌕ Filter] [＋ Task] │
│ ⚠ deadlock t3 → t5 → t3 · woke 2m ago                                [Show] [Dismiss]   │ ← banner (optional)
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ ▾ AWAITING APPROVAL · 1                                                                  │
│   ◇ login-form    Build the login form      worker-1   code ◇  security ✔   [Approve ▾] │
│ ▾ RUNNING · 2                                                                            │
│   ◐ design-spec   Design spec v2            worker-2   ⤷ —           4m                  │
│   ● sdk-bridge    SDK bridge                worker-1   ⤷ design-spec                     │
│ ▾ READY · 1                                                                              │
│   ○ release       Cut release               —          ⤷ login-form                      │
│ ▸ DONE · 5                                                                               │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ AGENTS  ○ lead claude 21%   ● worker-1 claude 64%   ◐ worker-2 pi 38%   [＋ Agent ▾]    │ ← agents strip
└──────────────────────────────────────────────────────────────────────────────────────────┘
                                         (selected task detail → inspector)
```

Columns layout:

```
┌ Board · app ─────────────────────────────────────────────────────────────── [List|Columns] ┐
│ QUEUED / READY      RUNNING              AWAITING APPROVAL     FAILED / BLOCKED   DONE      │
│ ┌──────────────┐   ┌──────────────┐     ┌──────────────┐      ┌─────────────┐   ┌────────┐ │
│ │○ release     │   │◐ design-spec │     │◇ login-form  │      │             │   │✔ t1 …  │ │
│ │ ⤷ login-form │   │ worker-2 4m  │     │ worker-1     │      │             │   │✔ t2 …  │ │
│ └──────────────┘   └──────────────┘     │[Approve][Rej]│      │             │   └────────┘ │
│                    ┌──────────────┐     └──────────────┘      │             │              │
│                    │● sdk-bridge  │                           │             │              │
│                    └──────────────┘                           └─────────────┘              │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

- List: `DataTable` grouped by status (order: approval, failed/blocked,
  running/claimed/waiting, ready, queued, done (collapsed), cancelled
  (collapsed)); columns glyph, id (mono bold), title, assignee
  (`--agent-name`), deps `⤷` coloured by dep status, review lanes, age;
  sortable, resizable columns; Filter field matches id, title, assignee,
  path.
- Columns: cards cannot be dragged between columns, because the workflow
  owns task status. The board is a view plus explicit actions.
- Selecting a task shows its **detail in the inspector** (opens it if hidden):
  status line, waiting on, role, deps (clickable), goal (TextView markdown),
  paths (leased ones in `ok`), leases, touched files, gate command, commit,
  review lanes, note / failure output (G7), timeline (`report`), and footer
  buttons by status: approval → **Approve** / **Reject…**; review/blocked →
  **Retry** / **Cancel…**; done → **Revert…** (dry run first, file list in the
  confirm); running → **Open Agent**. Double-click a task: open its assignee's
  pane. Right-click: Open Agent, Show Changes, Show in Files, Approve / Reject…,
  Retry, Cancel…, Revert…, Copy ID.
- `＋ Task` opens the New Task sheet (form: id, title, goal, paths, deps,
  gate, agent / role); `task_import` via File ▸ Import Plan….
- Agents strip: each agent chip shows glyph, name, harness, context %; click
  → agent tab; right-click → agent context menu. `＋ Agent ▾` → Add Worker.
  The strip expands (drag its top edge) into a full agents table with
  tokens, usage, last seen, stuck / exited hints.
- Leases, Link messages and Recent events are sub-views under a `⋯ More ▾`
  segmented control in the header (Tasks / Agents / Leases / Messages /
  Events), not stacked panels.

### 5.4 Files, Diff and Git

Per project. Cmd+Shift+4. Header segmented control: **Files** · **Changes**
(uncommitted) · **By Task** · **History** (Git), then `branch` and `N changed`
/ `clean` on the right.

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Files · app ▾   [Files|Changes|By Task|History]                main · 3 changed  [⌕]     │
├───────────────────────────┬──────────────────────────────────────────────────────────────┤
│ ▾ src                     │ src/login/Form.tsx                     [Unified|Split] [Wrap] │
│   ▾ login                 │──────────────────────────────────────────────────────────────│
│     M Form.tsx            │  12   import { signal } from "nsh";                          │
│     A Form.test.tsx       │  13 + const email = signal("");                              │
│   lib.rs                  │  14 + const password = signal("");                           │
│ ▸ tests                   │  15   export function Form() {                               │
│ AGENTS.md                 │                                                              │
│                           │                                                              │
│ [Open Path…]              │                                                              │
└───────────────────────────┴──────────────────────────────────────────────────────────────┘
   list 280pt (200–480)                       viewer
```

- **Files**: `Tree` (folders `info`, status letters `M A D ?` in their role
  colour) + viewer: read-only `Editor` with syntax highlighting and a change
  bar in the gutter, or rendered markdown (`TextView`; toggle Source /
  Preview in the viewer header). The tree is partial until `files_list`
  exists (G5); **Open Path…** (Cmd+Shift+O) fills the gap. Cmd+P inside Files
  opens a file finder (`Command`).
- **Changes**: changed files list + `DiffView` (unified default, Split toggle).
  Empty: "No uncommitted changes" + link "Recent task commits are in By Task".
- **By Task**: task commits list (`● Uncommitted` pinned, then `tN title
  agent +A −R age`) + `DiffView` with a commit header.
- **History**: commit log with ref chips and agent chips, mostly ⛔ (G6); v1
  shows per-task commits from `report`.
- Selecting a file shows its history and memory in the inspector.
- No git write actions (stage, commit, push, checkout, stash): there is no API
  and the app is not a git client. Right-click a file: Copy Path, Reveal in
  Tree, Show Tasks That Touched It, Open on Host (if the host offers it).

### 5.5 Memory

Per project. Cmd+Shift+5. Browses what the team has learned.

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Memory · app ▾   [⌕ Search memory…        ] [Path: src/** ▾] [Kind: All ▾]               │
├──────────────────────────────────────┬───────────────────────────────────────────────────┤
│ ◆ Shell chrome uses one status table │ ▲ gotcha · 01MB5XB8R7YZ…                          │
│ ▲ Operator API lacks pane geometry   │ Operator API lacks pane geometry, ANSI pane …     │
│ ≡ Root docs: AGENTS.md is the source │                                                   │
│ ■ bridge/API_GAPS.txt lists gaps     │ pane_list is flat (no split tree or zoom) …       │
│ ● NSH 0.12 needs GTK 4.14            │ about   docs/design/**  app/**  bridge/**         │
│                                      │ links   ■ bridge/API_GAPS.txt …                   │
│                                      │ from    task design-spec · worker-1 · 3d          │
└──────────────────────────────────────┴───────────────────────────────────────────────────┘
```

- List of nodes (kind glyph, tokens.md §6 memory kinds), search with
  `memory_search {query, path}`, detail with `memory_get`. Links are
  clickable; `about` globs link to Files. Read-only (agents write memory).

### 5.6 Machine and project pages

```
┌ mbp ─────────────────────────────────────────────────────────────────────────┐
│ ● mbp   online · direct · control until 2027-01-31        [Disconnect] [⋯]   │
├──────────────────────────────────────────────────────────────────────────────┤
│ PROJECTS                                                                     │
│ ● app      /work/app      team running · 4 agents · 5/8   [Open] [Stop team] │
│ ○ docs     /work/docs     stopped                         [Start team]       │
│ SESSIONS                                                                     │
│ ● default ◂ here   3 spaces · 7 panes                                        │
│ ○ scratch          stopped                                                   │
│ PAIRING                                                                      │
│ paired 2026-12-01 · expires 2027-01-31 · mode control          [Forget…]     │
└──────────────────────────────────────────────────────────────────────────────┘
```

```
┌ app ─────────────────────────────────────────────────────────────────────────┐
│ app on mbp   /work/app   ▓▓▓▓▓░░░ 5/8        [Board] [Files] [Memory] [⋯]   │
├──────────────────────────────────────────────────────────────────────────────┤
│ AGENTS                                                         [＋ Agent ▾]  │
│ ● worker-1  claude  worker  login-form   64%                                 │
│ ◐ worker-2  pi      worker  design-spec  38%                                 │
│ NEEDS YOU   ◇ login-form awaiting approval   [Approve]                       │
│ TEAM        layout main-left · board right · 2 workers       [Edit Team…]    │
│ BRANCHES    fix-login (2 agents) · docs                       [New Branch…]  │
└──────────────────────────────────────────────────────────────────────────────┘
```

Team config (`team_get` / `team_set`, confirm always) is edited in an
**Edit Team…** sheet. candi workspace / tab details (layout preset, board
visibility, compact) live in the project ⋯ menu under "Host layout ▸".

### 5.7 Command palette (Cmd/Ctrl+K)

```
            ┌──────────────────────────────────────────────────────┐
            │ ⌕ wor                                                │
            ├──────────────────────────────────────────────────────┤
            │ AGENTS                                               │
            │ ● worker-1        app · mbp    blocked     ⏎ open    │
            │ ◐ worker-2        app · mbp    working     ⌘⏎ split  │
            │ TASKS                                                │
            │ ◐ t7 workspace-…  app                                │
            │ COMMANDS                                             │
            │ ＋ New Worker (claude)…                       ⌘T     │
            │ ⊟ Split Right                                 ⌘D     │
            └──────────────────────────────────────────────────────┘
```

- `Command` dialog, 640pt wide, centred at 20% from the top. Searches agents,
  shells, projects, machines, tasks, files (seen paths), memory and every
  menu command (with its shortcut on the right). Empty query: recent items,
  then "Needs you". Prefixes: `>` commands only, `@` agents, `#` tasks, `/`
  files, `?` memory.
- Return opens (as tab), Cmd+Return opens as a split, Option+Return opens in
  the inspector. Esc closes.
- Cmd+P (Go to Agent…) opens the same palette with `@` pre-filled.

### 5.8 Dialogs, sheets and context menus

Shared rules: macOS dialogs are window-modal **sheets** sliding from the
toolbar; Linux uses centred `Dialog`s (libadwaita style). Default button on
the right (macOS) / per GTK conventions, Return = default, Esc = cancel.
Destructive actions use `AlertDialog` with a `--destructive` button and say
what happens ("Stop worker-2? It is working on design-spec and loses its
context."). Menus and popovers are `--popover` with `--radius` and one soft
shadow.

| Dialog / sheet | Opens from | Content |
|---|---|---|
| New Agent… | Cmd+T, `＋▾`, project ⋯ | project picker (current pre-selected), harness (claude / pi / codex), role, name (optional), Add → `agent_add` |
| New Shell | Cmd+Shift+T | project / machine, cwd; opens a host pane (`tab_create` or `pane_split`) |
| New Task… | Cmd+Shift+N, Board `＋ Task` | form → `task_add` |
| Open Project… | Cmd+O | recent projects per machine (running state right-aligned), Browse…, New Project…, Clone…; "already running in session S: switch / move here" confirm |
| Pair Machine… | File menu, sidebar ＋ | paste the `jgt1…` ticket (no camera on desktop) + code `OtpInput` + device name |
| Prompt… | Cmd+Return, agent actions | multi-line composer sheet (same as the inline composer) |
| Reject… | Board, Inbox | reason (required) → `review_reject` |
| Revert… | Board | dry-run file list, then confirm → `task_revert` |
| Rename Agent… / Rename Shell… | context menus | text field |
| Settings… | Cmd+, | window with toolbar tabs: General (launch, menu-bar extra, updates), Appearance (theme follows system / catppuccin / latte, font, terminal font size), Sidebar (sort, details, project views), Notifications (per kind, sound, DND), Keyboard (§5.9), Machines (paired list), Advanced (logs, reset) |
| Keyboard Shortcuts | Cmd+/, Help menu | searchable sheet grouped like the menus, shows current bindings and the ctrl+b layer if on |
| Onboarding | first launch | 3 steps: Pair a machine · tour of sidebar / inspector / Cmd+K · notifications permission. "Try the demo" uses the mock store. |

Context menus (right-click; also Shift+F10 / Menu key on the focused item):

| Target | Items |
|---|---|
| Agent (sidebar, Inbox, tab, Board chip) | Open · Open in New Tab · Open as Split · Show in Inspector · — · Prompt… · Send Esc · Approve / Reject… (when in approval) · — · Restart · Restart (Resume Chat) · Stop… · Rename… · Hide Pane · — · Open Task · Show Changes · Copy Pane ID |
| Shell | Open · Open as Split · Rename… · Close Shell… · Copy Pane ID |
| Project | Open Board · Open Files · Open Memory · — · New Agent… · New Shell · New Task… · — · Start Team / Stop Team… · Restart Agents ▸ (Idle only / All…) · Host layout ▸ (Apply Preset ▸, Show/Hide Board on Host, Compact On/Off) · Edit Team… · New Branch… · Move to Session… · — · Reveal in Machine Page |
| Machine | Open Machine Page · Reconnect · Disconnect · Rename… · Forget… |
| Task | see §5.3 |
| File | see §5.4 |
| Pane content | Copy · Paste · Send Selection to Lead · Find… · Clear Scrollback · Export Scrollback… |

### 5.9 Keyboard

Three layers, all remappable in Settings ▸ Keyboard (a table of every
action: name, shortcut, Record… button, Reset; conflicts are flagged):

1. **Platform shortcuts** (always on). `Cmd` on macOS, `Ctrl` on Linux;
   where Linux `Ctrl+<key>` would collide with a key the terminal needs, the
   Linux binding adds Shift (marked ‡) **only while a pane has focus**, the
   way GNOME Terminal does.
2. **Optional ctrl+b layer** (Settings ▸ Keyboard ▸ "Enable ctrl+b prefix
   (jonggrang TUI keys)", off by default). Same prefix and keys as candi,
   mapped to the same app actions as the menus. While pending, a small
   `ctrl+b…` popover appears next to the focused pane (and the optional key
   hint strip, if enabled, lists the next keys). `ctrl+b ctrl+b` sends a
   literal ctrl+b. With the layer off, ctrl+b goes to the pane.
3. **View keys**: arrow keys, Return, Space, Delete, type-to-select inside
   lists, tables and trees (standard list behaviour), never single letters
   that act without a modifier.

Platform shortcuts (primary set):

| Action | macOS | Linux |
|---|---|---|
| Command palette / Go to Anything | ⌘K | Ctrl+K |
| Go to Agent… | ⌘P | Ctrl+P ‡ |
| New Agent… | ⌘T | Ctrl+T ‡ |
| New Shell | ⇧⌘T | Ctrl+Shift+T |
| New Task… | ⇧⌘N | Ctrl+Shift+N |
| New Window | ⌘N | Ctrl+N ‡ |
| Open Project… | ⌘O | Ctrl+O ‡ |
| Close Tab / Split | ⌘W / ⌥⌘W | Ctrl+W ‡ / Ctrl+Alt+W |
| Select Tab 1…9 | ⌘1…9 | Alt+1…9 |
| Next / Previous Tab | ⇧⌘] / ⇧⌘[ , ⌃Tab / ⌃⇧Tab | Ctrl+PgDn / Ctrl+PgUp, Ctrl+Tab / Ctrl+Shift+Tab |
| Back / Forward | ⌘[ / ⌘] | Alt+← / Alt+→ |
| Split Right / Down | ⌘D / ⇧⌘D | Ctrl+Shift+D / Ctrl+Shift+E |
| Focus Next / Previous Split | ⌥⌘→ / ⌥⌘← (and ↑↓) | Ctrl+Alt+arrows |
| Zoom Split | ⇧⌘↩ | Ctrl+Shift+Return |
| Next Needing You | ⌘J | Ctrl+J ‡ |
| Inbox / Activity / Board / Files / Memory | ⇧⌘1…5 | Ctrl+Shift+1…5 |
| Toggle Sidebar | ⌃⌘S | Ctrl+Shift+B |
| Toggle Inspector | ⌥⌘I | Ctrl+Alt+I |
| Focus Sidebar / Main / Inspector | ⌥⌘0 / ⌥⌘1 / ⌥⌘2 | Ctrl+Alt+0 / 1 / 2 |
| Prompt… | ⌘↩ | Ctrl+Return |
| Interrupt (send Esc) | ⌘. | Ctrl+. |
| Approve Task | ⇧⌘A | Ctrl+Shift+A |
| Send Selection to Lead | ⇧⌘L | Ctrl+Shift+L |
| Show Changes | ⇧⌘C | Ctrl+Shift+G |
| Find | ⌘F | Ctrl+Shift+F (in a pane) / Ctrl+F |
| Copy / Paste (pane) | ⌘C / ⌘V | Ctrl+Shift+C / Ctrl+Shift+V |
| Paste and Send | ⇧⌘V | Ctrl+Shift+Alt+V |
| Clear Scrollback | ⌥⌘K | Ctrl+Shift+K |
| Text size bigger / smaller / reset | ⌘= / ⌘- / ⌘0 | Ctrl+= / Ctrl+- / Ctrl+0 |
| Settings | ⌘, | Ctrl+, |
| Keyboard Shortcuts | ⌘/ | Ctrl+? |
| Full Screen | ⌃⌘F | F11 |
| Menu (Linux) | — | F10 |
| Context menu | ⇧F10 | Shift+F10 / Menu |

‡ Linux, pane focused: add Shift (Ctrl+Shift+T is New Shell, so New Agent
becomes Ctrl+Shift+Alt+T while a pane has focus; the Shortcuts sheet shows
the binding that is live right now).

On macOS every ⌘ shortcut is consumed by the app; Ctrl and Option keys go to
the pane (Option as Meta is a setting). On Linux, Ctrl+letter goes to the
pane unless listed above for a non-pane focus.

Optional ctrl+b layer (power users; candi defaults from
`candi/src/config/model.rs:1297-1384`):

| `ctrl+b` then | Action |
|---|---|
| `?` | Keyboard Shortcuts |
| `s` | Settings |
| `g` | Command palette (Go to Anything) |
| `N` | Open Project… |
| `c` | New Agent… (in a project) / New Shell |
| `n` / `p`, `1`…`9` | next / previous tab, tab N |
| `X` | Close Tab |
| `v` / `-` | Split Right / Split Down |
| `x` | Close Split |
| `z` | Zoom Split |
| `h j k l`, `tab` / `shift+tab` | focus split left / down / up / right, cycle splits |
| `b` | Toggle Sidebar |
| `B` | Next Needing You |
| `a` / `A` | Open Board / toggle board on host |
| `t` | Activity |
| `w` | Focus Sidebar |
| `S` | Machine page (sessions) |
| `m` | context menu of the focused item |
| `o` | open the latest notification's target |
| `y` | Send Selection to Lead |
| `i` / `I` | Hide Agent Pane / Show Hidden Agents |
| `e` | Export Scrollback (opens in a read-only Editor sheet) |
| `[` | Find in pane (copy mode with vi keys inside the Terminal) |
| `q` | Disconnect from the current machine |
| `R` | Reload settings and theme |
| `ctrl+b` | send ctrl+b to the pane |
| `esc` | cancel |

Keys candi has but the app cannot honour (`T` rename tab, `H J K L` swap,
`W` rename workspace) stay unbound until the API offers them (G10).

### 5.10 Mouse, trackpad and drag and drop

| Gesture | Action |
|---|---|
| click sidebar row | open (preview tab); double-click pins; Cmd-click new tab; Option-click split |
| drag sidebar row / tab onto content | drop zones: tab, split left / right / top / bottom |
| drag tab out of window | new window; between windows: move |
| drag tab within bar | reorder |
| drag split divider | resize (app-side); double-click divider: equalise |
| drag sidebar / inspector edge | resize; double-click resets; drag past min collapses |
| right-click anything | its context menu (§5.8) |
| two-finger swipe left / right (main area) | Back / Forward |
| pinch / Cmd+scroll in a pane | text size |
| scroll in a pane | its scrollback |
| hover a glyph, pill or truncated text | tooltip with the full text and the shortcut |
| drop a file onto a pane | pastes its path (upload ⛔ G11) |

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

iPad, small laptop windows, foldables. The desktop model, reduced to one
main view:

```
┌──────────────────────────────────────────────────────────┐
│ ☰  app › worker-1            ⌕   ◐3 ●1 ◇1   ＋   ◨        │ ← toolbar 52pt (no tab bar)
├──────────────────────────────────────────────────────────┤
│ ● worker-1   claude · worker                     [⋯]     │
│   login-form · blocked: permission     [Approve][Prompt] │
├──────────────────────────────────────────────────────────┤
│ > Allow edit to src/lib.rs? (y/n)                        │
│                                                          │
│              Terminal (one pane)                         │
│                                                          │
├──────────────────────────────────────────────────────────┤
│ Esc Ctrl Tab ← ↑ ↓ → ⎘  ✎                                │ ← key bar, only without a hardware keyboard
└──────────────────────────────────────────────────────────┘

 sidebar open (☰, or swipe from the left edge):
┌──────────────────────┬───────────────────────────────────┐
│ ● Inbox           2  │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│ ⟳ Activity           │░░░░░░ main view dimmed (scrim) ░░░│
│ MACHINES             │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│ ▾ ● mbp              │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│   ▾ app        5/8   │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│     ● worker-1    •  │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│     ◐ worker-2       │░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
└──────────────────────┴───────────────────────────────────┘
```

- **Sidebar** is the desktop source list (§4.4) as an overlay panel (320pt)
  over a `crust` 40% scrim: open with ☰, a left-edge swipe or the sidebar
  shortcut; choosing an item closes it. In landscape at >= 900pt the user can
  pin it docked (then the main view shrinks).
- **One main view**: no tab bar and no splits. Back / Forward (toolbar ‹ ›
  appear when there is history, and a right-swipe on the header) step
  through recently opened items. The palette (⌕ / Cmd+K) is the fast switch.
- **Inspector** opens as an overlay from the right (◨), 320pt, same content
  as desktop.
- **Full views**: Board shows the List layout with task detail in the
  inspector overlay; Files shows the list and the viewer side by side at
  >= 800pt, else list → pushed viewer.
- Dialogs are centred (`max-w 560pt`); context menus are popup menus with a
  pointer, a sheet on touch (long press).
- Hardware keyboard: the platform shortcuts (§5.9) work at any width, and
  the key bar hides. Without one, the mobile key bar (§6.2) shows under the
  terminal.
- Toolbar status pills and notifications behave as on desktop.
- Landscape phone (< 640pt tall but wide) stays on the mobile layout.

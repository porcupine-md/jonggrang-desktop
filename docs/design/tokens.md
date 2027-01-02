# Design tokens

## 0. v3 (current)

Design v3 (approved; sources: `design/previews/v3/system-tokens.png`,
`design/previews/v3/system-components.png`, `design/pencil-v3.txt`,
`design/refs/ANALYSIS.md` "Adopt for jonggrang") replaces the catppuccin chrome
with herdr's neutral greys. Catppuccin hues stay **only** for the terminal's ANSI
colours (`ok`, `info`, `warn`, `err`, `review`, `agent-name`, read by
`screens/panes/vt.ts` `ANSI_TOKENS`). Sections 1 to 6 below are the v2 reference:
screens not yet moved to v3 still use their components and glyph tables.

### 0.1 Colours (`app/theme.json`)

| v3 token | Dark | Light (first pass) | Use |
|---|---|---|---|
| `background` | `#121316` | `#f6f6f7` | window, sidebar (`sidebar`, `crust`, `base` too) |
| `surface` | `#191c1e` | `#ffffff` | terminal, content, cards (`card`, `mantle` too) |
| `raised` | `#252629` | `#e9eaec` | selected row, active tab, neutral button, sheet (`secondary`, `muted`, `accent`, `popover`, `surface0`, `input`) |
| `hairline` | `#1f2023` | `#e1e2e5` | the only lines, where surfaces meet (`border`, `sidebar-border`) |
| `strong` | `#ecedef` | `#111214` | names, titles |
| `foreground` | `#c5c7cc` | `#2b2d31` | body text |
| `muted-foreground` | `#8a8b90` | `#696b71` | task titles, secondary text |
| `faint` | `#58595c` | `#9a9ca1` | ages, group labels, idle (`overlay1`, `idle`) |
| `tone-blue` | `#80a5fc` | `#2f6feb` | working, done-unseen, primary (`primary`, `ring`, `status-info`, `unread`) |
| `tone-amber` / `tone-amber-bg` | `#e1a24f` / `#3b3124` | `#a8640f` / `#f6ead8` | needs you, Yes on a confirm (`status-warn`) |
| `tone-red` / `tone-red-bg` | `#f24346` / `#3a1f21` | `#d7263d` / `#f9e1e3` | failed, errors, count badges only (`destructive`, `status-error`) |
| `tone-green` | `#7fc98b` | `#2f8f46` | ok, added (`status-ok`) |
| `tone-teal` | `#6cc4c0` | `#1e8c87` | project avatars |
| `tone-violet` / `tone-violet-bg` | `#a992f2` / `#2c2740` | `#7a5cd6` / `#ece6fa` | blocked: task blocked or waiting on a dep/path (v4 §2) |
| `harness-claude` / `harness-claude-bg` | `#e8956b` / `#4a2e24` | `#b4532a` / `#f3ded3` | Claude harness avatar (orange-brown square, "C") |
| `harness-pi` / `harness-pi-bg` | `#a9bdd8` / `#353c4b` | `#4a5a73` / `#dde3ec` | Pi harness avatar (slate square, "π") |
| `on-tone` | `#121316` | `#ffffff` | text on a blue / amber fill (`primary-foreground`) |

The shadcn roles map onto these, so v2 screens already get the neutral palette.
Never use red for attention: attention is amber.

### 0.2 Type

Inter (OFL, `app/assets/fonts/Inter-*.ttf`, registered by `src/ui/fonts.ts`) is
`font-sans`, the default for all chrome. JetBrains Mono (`font-mono`) is only for
the terminal, diffs, code / ids / paths and keys.

| Step (`V3_TEXT`) | Size / line / weight | Use |
|---|---|---|
| `title` | 34 / 40 / 700 | mobile large title |
| `xl` | 20 / 26 / 600 | section titles ("Needs you") |
| `lg` | 15 / 20 / 600 | project names, sheet titles |
| `md` | 13 / 18 / 400 | default UI text, rows |
| `sm` | 12 / 16 / 400 | meta (branch · count, ages) |
| `xs` | 11 / 14 / 600 | uppercase group labels |
| mono | 13 / 1.5 | terminal, code, keys |

### 0.3 Spacing, radius, elevation

8pt grid: `space-1..6` = 4, 8, 12, 16, 24, 32. Radius (`V3_RADIUS`): `sm` 4 (keys,
badges, avatars), `row` 6 (rows, pills, buttons; theme `--radius`), `card` 12
(cards, sheets), `pill` full (tab bar, key capsule). **No shadows**; hairlines only
where surfaces meet. Rows and tabs are 28pt, header 28pt, mobile rows 56pt.

### 0.4 Status

One colour per meaning, drawn shapes, no font glyphs. Resolve with the one
resolver, then map: `v3Status(resolveAgentStatus(pane, team))`.

| v3 state | From `AgentStatus` | Mark (`StatusIndicator`) |
|---|---|---|
| `working` | working | small blue spinner (10pt ring, spinning) |
| `done` | done (unseen) | blue dot (7pt) |
| `needs-you` | blocked, needs-you | amber "Needs you" pill |
| `failed` | error | red "Failed" pill |
| `idle` | idle, unknown | nothing on rows (row dimmed); hollow faint dot alone |

### 0.5 Components (`src/ui/Kit.tsx`, gallery `src/ui/kit.entry.tsx`)

`Label` (Inter text in the v3 scale), `Pill`, `StatusIndicator`, `LetterAvatar`
(project colour from `projectColor(name)`, never red; "app" is teal), `HarnessIcon`
(tinted square with the harness letter, 16/20/28: claude `C` on `harness-claude-bg`,
pi `π` on `harness-pi-bg`, codex `X` green, any other harness its first letter on a
stable tone tint; never `·`), `Icon` (`src/ui/Icons.tsx`: drawn Lucide line icons
on a Canvas, `IconButton` draws a name or a known Unicode stand-in), `ActionButton`
(`primary` blue, `neutral` raised, `ghost`, `attention` amber, `danger` red tint),
`TabChip`, `SidebarGroup`, `SidebarRow`, `ProjectRow`, `AgentRow`, `InsetCard`,
`GroupedList` / `GroupedRow`, `KeyCap` / `KeyCapsule` (`V3_KEYS`), `RoundButton`,
`Banner`, `CardSheet` (the v3 bottom sheet). Names differ from the v2 components
(`Button`, `SidebarSection`, `BottomSheet`, `KeyBar` …) so both live side by side
until every screen has moved.

## v2 reference (catppuccin roles; ANSI and screens not yet on v3)

The v2 app drew every colour from **one palette**, by role, exactly like
jonggrang's own screens do (`jg_proto::palette`, see
`jonggrang2/docs/themes.md`). A theme therefore looks the same in candi
(`jonggrang attach`), in the board TUI and in the native app.

Sources:

- candi theme values: `jonggrang2/candi/src/app/state.rs` (`Palette::catppuccin()`,
  `Palette::catppuccin_latte()`), exported as `candi::config::theme::ThemeTokens`.
- role derivation: `jonggrang2/crates/jg-proto/src/palette.rs` (`Palette::from_tokens`).
- role usage: `jonggrang2/docs/themes.md` (board and file-viewer tables).

The app ships **catppuccin** (dark, = Mocha) and **catppuccin-latte** (light),
following the system appearance (NSH `colorScheme()`, `dark:` prefix). Other
candi themes are a later addition: the mapping below is mechanical, so any
`ThemeTokens` set can be converted with the same `from_tokens` rules.

## 1. Raw candi tokens (catppuccin)

| candi token | Mocha (dark) | Latte (light) | candi meaning |
|---|---|---|---|
| `accent` | `#89b4fa` | `#1e66f5` | focus, keys, active tab |
| `panel_bg` | `#181825` | `#eff1f5` | panels, popups (mantle) |
| `sidebar_bg` | terminal bg (`Reset`) | terminal bg | sidebar |
| `active_row_bg` | `#1e1e2e` | `#e6e9ef` | active sidebar row |
| `selection_bg` | `#313244` | `#bdd0f5` | selection |
| `surface0` | `#313244` | `#ccd0da` | raised surface |
| `surface1` | `#45475a` | `#bcc0cc` | borders, raised surface 2 |
| `surface_dim` | `#1e1e2e` | `#e6e9ef` | base background |
| `overlay0` | `#6c7086` | `#9ca0b0` | muted text, unfocused borders |
| `overlay1` | `#7f849c` | `#8c8fa1` | dim labels |
| `text` | `#cdd6f4` | `#4c4f69` | body text |
| `subtext0` | `#a6adc8` | `#6c6f85` | secondary text |
| `mauve` | `#cba6f7` | `#8839ef` | branch / review |
| `green` | `#a6e3a1` | `#40a02b` | done / idle |
| `yellow` | `#f9e2af` | `#df8e1d` | working / waiting |
| `red` | `#f38ba8` | `#d20f39` | needs attention / blocked |
| `blue` | `#89b4fa` | `#1e66f5` | unseen / done notification |
| `teal` | `#94e2d5` | `#179299` | notification accent, agent names |
| `peach` | `#fab387` | `#fe640b` | interrupted / warning |

## 2. jonggrang palette roles (derived)

`Palette::from_tokens` rules, applied to catppuccin:

| Role | Rule | Mocha | Latte |
|---|---|---|---|
| `base` | `surface_dim` | `#1e1e2e` | `#e6e9ef` |
| `mantle` | `panel_bg` | `#181825` | `#eff1f5` |
| `crust` | `mantle` mixed 30% (dark) / 7% (light) towards black | `#11111a` | `#dee0e4` |
| `surface0`, `surface1` | same | `#313244`, `#45475a` | `#ccd0da`, `#bcc0cc` |
| `text` | `text`, nudged to >= 4.5:1 on base and mantle | `#cdd6f4` | `#4c4f69` |
| `subtext` | `subtext0` | `#a6adc8` | `#6c6f85` |
| `muted` | `overlay0` | `#6c7086` | `#9ca0b0` |
| `accent` | `accent` | `#89b4fa` | `#1e66f5` |
| `accent2` | `teal` | `#94e2d5` | `#179299` |
| `selection` | `selection_bg` | `#313244` | `#bdd0f5` |
| `border` | `surface1` | `#45475a` | `#bcc0cc` |
| `border_focus` | `accent` | `#89b4fa` | `#1e66f5` |
| `ok` | first of green, teal | `#a6e3a1` | `#40a02b` |
| `info` | first of blue, teal, accent far enough from taken hues | `#89b4fa` | `#1e66f5` |
| `warn` | first of yellow, peach | `#f9e2af` | `#df8e1d` |
| `error` | first of red, peach | `#f38ba8` | `#d20f39` |
| `review` | first of mauve, teal, accent, blue | `#cba6f7` | `#8839ef` |
| `diff_add_bg` | base mixed 20% (dark) / 25% (light) with green | `#394545` | `#bad3b6` |
| `diff_remove_bg` | base mixed with red | `#483246` | `#e3b0bc` |

(Mixed values are rounded; the implementation must compute them with the same
`Colour::mix` so they match candi to the byte.)

## 3. shadcn tokens (what NSH components read)

NSH base components are headless shadcn-style; they read the usual CSS-ish
tokens. Map them from the roles above:

| shadcn token | Role | Mocha | Latte | Notes |
|---|---|---|---|---|
| `--background` | `base` | `#1e1e2e` | `#e6e9ef` | window and pane background |
| `--foreground` | `text` | `#cdd6f4` | `#4c4f69` | |
| `--card` | `mantle` | `#181825` | `#eff1f5` | sidebars, cards, inbox rows |
| `--card-foreground` | `text` | | | |
| `--popover` | `mantle` | `#181825` | `#eff1f5` | menus, popovers, Command (candi popups use `mantle` + rounded `border_focus`) |
| `--popover-foreground` | `text` | | | |
| `--primary` | `accent` | `#89b4fa` | `#1e66f5` | primary buttons, active tab fill |
| `--primary-foreground` | `mantle` (candi `accent_foreground`) | `#181825` | `#eff1f5` | text on accent |
| `--secondary` | `surface0` | `#313244` | `#ccd0da` | secondary buttons |
| `--secondary-foreground` | `text` | | | |
| `--muted` | `surface0` | `#313244` | `#ccd0da` | |
| `--muted-foreground` | `muted` | `#6c7086` | `#9ca0b0` | ids, ages, dim text |
| `--accent` | `surface0` | `#313244` | `#ccd0da` | hover / highlighted row (shadcn's "accent" is a hover surface, NOT candi's accent) |
| `--accent-foreground` | `text` | | | |
| `--destructive` | `error` | `#f38ba8` | `#d20f39` | stop, cancel, revert |
| `--destructive-foreground` | `mantle` | | | |
| `--border` | `border` | `#45475a` | `#bcc0cc` | pane borders, separators |
| `--input` | `surface1` | `#45475a` | `#bcc0cc` | input borders |
| `--ring` | `border_focus` | `#89b4fa` | `#1e66f5` | focus ring, focused pane border |
| `--sidebar` | `crust` | `#11111a` | `#dee0e4` | app sidebar (candi draws it on terminal bg, darker than panes) |
| `--sidebar-accent` | `surface0` | | | active sidebar row (candi `active_row_bg` is `base`; on `crust` we use `surface0` for contrast) |
| `--selection` | `selection` | `#313244` | `#bdd0f5` | selected rows, text selection |

Extra app tokens (not shadcn):

| Token | Role | Use |
|---|---|---|
| `--status-ok` | `ok` | done, passed, idle-finished |
| `--status-info` | `info` | working, running, claimed |
| `--status-warn` | `warn` | waiting, context >= 60%, interrupted |
| `--status-error` | `error` | blocked, failed, needs you |
| `--status-review` | `review` | approval, review lanes |
| `--agent-name` | `accent2` | agent names, lease holders |
| `--diff-add` / `--diff-remove` | `diff_add_bg` / `diff_remove_bg` | DiffView line backgrounds |
| `--unread` | `blue` (= `info` in catppuccin) | unread dot (Inbox, tabs) |

Dark/light: emit both sets; NSH `dark:` selects. A user-picked candi theme
later replaces both with that theme's single palette.

## 4. Typography

The desktop app is a native app: chrome (sidebar, toolbar, tabs, menus,
headers, tables, inspector) uses the system UI sans. Monospace is kept for
terminal content and for machine-ish text: ids, paths, commands, diffs, last
output lines, shortcuts in tooltips.

| Token | Value |
|---|---|
| `--font-mono` | `JetBrains Mono`, fallback `Geist Mono`, `ui-monospace` |
| `--font-sans` | system UI (SF Pro / Inter / Roboto) |
| Terminal pane font | `--font-mono`, user-sizable (default 13pt desktop, 12pt phone) |

Type scale (pt; line height in brackets):

| Step | Size | Use |
|---|---|---|
| `text-2xs` | 10 (14) | badges, glyph counters, key caps on the key bar |
| `text-xs` | 11 (16) | status bar, split headers, sidebar meta (ids, ages, %), section headers |
| `text-sm` | 13 (18) | default desktop UI text: sidebar rows, tabs, table rows, menus, inspector |
| `text-base` | 15 (22) | mobile body, inbox row title, sheet body |
| `text-lg` | 17 (24) | mobile nav titles, sheet titles, desktop agent / view header name |
| `text-xl` | 20 (28) | empty states, pairing screen |

Weights: 400 body, 600 headings, view titles and unread sidebar names, 700
only for the app wordmark. Sidebar section headers (`MACHINES`, `NEEDS YOU`)
are `text-xs` 600 uppercase in `--muted-foreground` with 0.5pt tracking, as in
macOS source lists. Mobile uses sans for titles and mono for ids, status and
terminal.

## 5. Spacing, sizing, radius

4pt grid: `1 = 4pt`. Desktop sizes follow native macOS / GNOME proportions
(they are not derived from terminal cells).

| Token | Value | Use |
|---|---|---|
| `space-1` .. `space-6` | 4, 8, 12, 16, 20, 24 | paddings, gaps |
| Row height (desktop) | 28 sidebar, 28 table, 24 menu item | source list, DataTable, Menu |
| Row height (mobile) | 56 single line, 72 two-line | inbox rows |
| Toolbar height | 52 macOS (unified title bar), 46 Linux header bar | desktop |
| Tab bar height | 32 | desktop main-area tabs; tab min width 120, max 240 |
| Agent / view header | 56 (two lines + actions); split header 28 | desktop main area |
| Status bar height | 22 | optional, off by default |
| Sidebar width | 240 default, 200..360, hidden 0 | source list; indent 16 per level |
| Inspector width | 300 default, 260..420 | right panel |
| Main view min width | 560 | panels give way below it (README §2) |
| Composer | 44 min, grows to 160 | agent view |
| Split divider | 1pt line, 6pt hit area | ResizablePanelGroup |
| Terminal padding | 12 | Terminal widget inside a view |
| Touch target | >= 44pt | every tappable on mobile, key bar keys |
| Key bar height | 44 (+ safe area) | mobile terminal |
| Bottom tab bar | 49 (+ safe area) | mobile |

| Radius token | Value | Use |
|---|---|---|
| `--radius-none` | 0 | terminal area, split dividers, window-edge panels |
| `--radius-sm` | 4 | badges, key caps, inputs, toolbar buttons, tabs (top corners) |
| `--radius` | 8 | popovers, menus, Command palette, toasts, Board cards, callouts, selected sidebar row (inset 6pt) |
| `--radius-lg` | 12 | sheets (top corners), dialogs, mobile cards |

Elevation: no shadows on the sidebar, main area or inspector (they are
separated by 1pt `--border` lines); popovers, menus, toasts and the palette get
one soft shadow plus a 1pt `--border` border (`--ring` when keyboard-focused).
Sheets and the tablet sidebar overlay use a `crust` backdrop at 40–60%.

## 6. Status glyphs and colours

One table for all surfaces. The glyph is always shown **with** its colour,
never colour alone (accessibility), and the same glyph is used on desktop and
mobile.

### Task status (board)

From `jonggrang2/docs/themes.md` and `crates/jg-cli/src/tui.rs` (`✔ ◐ ● ◔ ◇ ✖ ○ ⊘`):

| Status | Glyph | Role | Label |
|---|---|---|---|
| `done` | `✔` | `ok` | done |
| `running` | `◐` | `info` | running |
| `claimed` | `●` | `info` | claimed |
| `waiting` | `◔` | `warn` | waiting (on a task or lease) |
| `approval` | `◇` | `review` | awaiting approval (+ lanes) |
| `review` | `✖` | `error` | gate failed, in review |
| `blocked` | `✖` | `error` | blocked |
| `ready` | `○` | `accent` | ready (deps done, unclaimed) |
| `queued` | `○` | `muted` | queued (deps open) |
| `cancelled` | `⊘` | `muted` | cancelled |
| deadlock (overlay) | `✖` | `error` | deadlock detected |

### Agent status (every surface)

The app does not use candi's chrome colours (working in yellow): one
table is used on desktop, tablet and mobile, for the sidebar, tabs, agent
headers, Inbox, Board, palette and notifications. It matches the board TUI.
candi's own chrome table (`candi/src/client/shell.rs:185-243`) is not used.

Status priority, used for sorting and for the aggregate state of a collapsed
machine or project: needs you (blocked, error, stuck, exited) > done unseen >
working > idle > hidden > unknown.

Source: the board TUI's agent column (`jg-cli/src/tui.rs:851`, `theme::agent`).

| State | Glyph | Role | Inbox bucket | Meaning |
|---|---|---|---|---|
| blocked / needs you | `●` | `error` | 1 needs-you | waiting on the human |
| error / failed, unseen | `✗` | `error` | 1 needs-you | finished with failure |
| stuck (watchdog `agent.stuck`) | `⚠` | `error` | 1 needs-you | `stuck: reason` |
| exited | `⊘` | `error` (the board shows a restart hint) | 1 needs-you | pane gone, restartable |
| working | `◐` (native activity spinner on mobile; candi spinner frames `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`) | `info` | 2 working | busy |
| done (unseen) | `✔` + unread dot | `ok` | 3 done | finished, not yet looked at |
| idle | `○` | `muted` | 4 idle | at prompt |
| hidden | `◌` | `muted` | 4 idle | pane parked |

Context meter (board agent rows): `context_used` 0..1 shown as `▰▰▱▱ NN%`
(natively: a 4-segment bar + `NN%`). It is `ok` below 60%, `warn` from 60%,
and `error` above the board's `CONTEXT_WARN`.

Plain shells show no status glyph (a `›_` shell icon in `--muted-foreground`
instead). The optional ctrl+b layer's pending popover uses `--primary`.
Settings ▸ Appearance offers the alternative "symbols" set (`×` needs you,
`✓` done) for users who prefer it.

Memory node kinds (Memory view, inspector): decision `◆` `accent`, gotcha `▲` `warn`,
convention `≡` `info`, module `■` `review`, fact `●` `ok`, retracted `✗` `muted`.

Unread marker: `•` in `blue`/`info`, on tabs, sidebar rows and inbox rows,
cleared when the pane is visible in any window (done/error stay until seen).

Harness badges (`claude`, `pi`, `codex`, ...): small pill, each harness its own
hue from `status_hues()` order (`info`, `review`, `accent2`, `ok`, `warn`) at
20% background tint with full-strength text.

### File / git status (Files view, diffs, inspector)

| Status | Glyph | Role |
|---|---|---|
| added | `A` / `+` | `ok` |
| modified | `M` / `~` | `warn` |
| deleted | `D` / `-` | `error` |
| untracked | `?` | `accent2` |
| conflict | `U` / `!` | `error` |
| renamed | `R` | `info` |
| directories, links, hunk headers | | `info` |
| labels, stash, untouched | | `review` |

### Connection / machine status (sidebar, toolbar, machine page, mobile Machines)

| State | Glyph | Role |
|---|---|---|
| online (iroh direct) | `●` | `ok` |
| online (relay / lite) | `◐` | `ok` (label "relay") |
| connecting | spinner | `info` |
| offline | `○` | `muted` |
| revoked / mode too low | `✖` | `error` |
| read-only mode | text badge `read-only` (no glyph) | `warn` |

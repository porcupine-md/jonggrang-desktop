# Design tokens

The native app draws every colour from **one palette**, by role, exactly like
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

The app is a terminal companion: monospace is the identity, a UI sans is used
for chrome only where it helps readability on phones.

| Token | Value |
|---|---|
| `--font-mono` | `JetBrains Mono`, fallback `Geist Mono`, `ui-monospace` |
| `--font-sans` | system UI (SF Pro / Inter / Roboto) |
| Terminal pane font | `--font-mono`, user-sizable (default 13pt desktop, 12pt phone) |

Type scale (pt; line height in brackets):

| Step | Size | Use |
|---|---|---|
| `text-2xs` | 10 (14) | badges, glyph counters, key caps on the key bar |
| `text-xs` | 11 (16) | hint bar, pane titles, sidebar meta (ids, ages, %) |
| `text-sm` | 13 (18) | default UI text: sidebar rows, tabs, table rows, menus |
| `text-base` | 15 (22) | mobile body, inbox row title, sheet body |
| `text-lg` | 17 (24) | mobile nav titles, sheet titles |
| `text-xl` | 20 (28) | empty states, pairing screen |

Weights: 400 body, 600 headings/section titles (candi: bold `accent`
headings), 700 only for the `JONGGRANG` badge. Desktop chrome uses `text-sm`
mono everywhere so it reads like attach; mobile uses sans for titles and mono
for ids, status and terminal.

## 5. Spacing, sizing, radius

4pt grid: `1 = 4pt`. One terminal cell on desktop is ~8x18pt at 13pt mono;
the desktop chrome sizes below are chosen so attach's cell-based geometry
maps to whole widgets.

| Token | Value | Use |
|---|---|---|
| `space-1` .. `space-6` | 4, 8, 12, 16, 20, 24 | paddings, gaps |
| Row height (desktop) | 24 | sidebar row, table row, menu item (= one attach line + padding) |
| Row height (mobile) | 56 single line, 72 two-line | inbox rows |
| Tab bar height | 28 | desktop tab strip (attach: 1 line) |
| Hint bar height | 22 | desktop bottom bar (attach: 1 line) |
| Sidebar width | 208 default (26 cols), 144..288 (18..36 cols) | left sidebar: spaces on top, agents below |
| Sidebar section split | 50% / 50%, draggable 10..90% | candi `sidebar_split` |
| Collapsed sidebar | 32pt (candi compact = 4 cols) | workspace numbers + status icons |
| Pane gap / border | 1pt border, 0 gap | panes touch like candi's box borders |
| Touch target | >= 44pt | every tappable on mobile, key bar keys |
| Key bar height | 44 (+ safe area) | mobile terminal |
| Bottom tab bar | 49 (+ safe area) | mobile |

| Radius token | Value | Use |
|---|---|---|
| `--radius-none` | 0 | panes, tab strip, sidebars (terminal look) |
| `--radius-sm` | 4 | badges, key caps, inputs |
| `--radius` | 8 | popovers, menus, Command, toasts (candi popups have rounded corners) |
| `--radius-lg` | 12 | sheets (top corners), dialogs, mobile cards |

Elevation: no shadows on desktop panes; popovers/menus/Command get one soft
shadow plus a 1pt `border_focus` border (candi: rounded `border_focus`). Sheets
use a `crust` backdrop at 60% opacity.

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

### Agent status: shell chrome (sidebar, pane titles, navigator, tab badges)

These come straight from candi (`candi/src/client/shell.rs:185-243`,
`ui/panes.rs:733-749`, `client/shell/tabs.rs:400-427`). candi colours
**working in yellow** in its chrome. The desktop shell keeps that, so it
matches `jonggrang attach` exactly. The board below uses `info` for working,
like the board TUI.

| State | Sidebar / pane title / navigator glyph | Tab badge | Activity icon | candi colour → token |
|---|---|---|---|---|
| blocked (needs you; kinds `permission`, `question`, `auth`) | `●` | `!` (bold) | `!` | `red` → `--status-error` |
| working | `◐` | `●` | `●` | `yellow` → `--status-warn` |
| done, not yet seen ("finished") | `✔` | `✓` | `✓` | `green` → `--status-ok` |
| error, not yet seen | (as blocked) | `!` | `✗` | `red` → `--status-error` |
| idle (seen) | `○` | `○` | (not listed) | `overlay0` → `--muted-foreground` |
| unknown / plain shell | `·` (pane titles: none) | none | (not listed) | `overlay0` |

candi's alternative `status_indicators = "symbols"` set (`×` blocked, `✓` done)
is a Settings → Indicators option, as in candi.

Status priority, used for sorting and for the aggregate state of a tab or a
collapsed group: blocked 4 > done 3 > working 2 > idle 1 > unknown 0
(`client/shell.rs:209-218`). Pane-title glyphs are always bold. The navigator
marks the current pane with `◆`.

### Agent status: board and Inbox

The board TUI's agent column (`jg-cli/src/tui.rs:851`, `theme::agent`) and the
mobile Inbox:

| State | Glyph | Role | Inbox bucket | Meaning |
|---|---|---|---|---|
| blocked / needs you | `●` | `error` | 1 needs-you | waiting on the human |
| error / failed, unseen | `✗` | `error` | 1 needs-you | finished with failure |
| stuck (watchdog `agent.stuck`) | `⚠` | `error` | 1 needs-you | `stuck: reason` |
| exited | `⊘` | `error` (the board shows a restart hint) | 1 needs-you | pane gone, restartable |
| working | `◐` (native activity spinner on mobile; candi spinner frames `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`) | `info` | 2 working | busy |
| done (unseen) | `✔` + unread dot | `ok` (board: `accent`) | 3 done | finished, not yet looked at |
| idle | `○` | `ok` on the board, `muted` in the Inbox | 4 idle | at prompt |
| hidden | `◌` | `muted` | 4 idle | pane parked |

Context meter (board agent rows): `context_used` 0..1 shown as `▰▰▱▱ NN%`
(natively: a 4-segment bar + `NN%`). It is `ok` below 60%, `warn` from 60%,
and `error` above the board's `CONTEXT_WARN`.

Hint-bar mode badges (`hint_bar.rs:511-522`, text in `mantle`, bold):

| Badge | Background |
|---|---|
| ` NORMAL ` | `green` (`--status-ok`) |
| ` PREFIX ` | `accent` (`--primary`) |
| ` NAVIGATE ` | `blue` |
| ` RESIZE ` | `mauve` (`--status-review`) |
| ` COPY ` | `yellow` (`--status-warn`) |
| ` POPUP ` | `overlay1` |
| ` ERROR ` | `red` |

Memory node kinds (board `m`): decision `◆` `accent`, gotcha `▲` `warn`,
convention `≡` `info`, module `■` `review`, fact `●` `ok`, retracted `✗` `muted`.

Unread marker: `•` in `blue`/`info`, on tabs, sidebar rows and inbox rows,
cleared when the pane is visible (candi: done/error stay until seen).

Harness badges (`claude`, `pi`, `codex`, ...): small pill, each harness its own
hue from `status_hues()` order (`info`, `review`, `accent2`, `ok`, `warn`) at
20% background tint with full-strength text.

### File / git status (Files tab, git, changes)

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

### Connection / machine status (Machines tab, title bar)

| State | Glyph | Role |
|---|---|---|
| online (iroh direct) | `●` | `ok` |
| online (relay / lite) | `◐` | `ok` (label "relay") |
| connecting | spinner | `info` |
| offline | `○` | `muted` |
| revoked / mode too low | `✖` | `error` |
| read-only mode | text badge `read-only` (no glyph) | `warn` |

# herdr and Rex, from their real pixels, compared with jonggrang

Sources: `herdr/SOURCES.txt` and `rex/SOURCES.txt`. Every image there was opened and looked at.
Hex values were sampled with ImageMagick from the images: the dominant colours of a cropped
region (`-colors 6` histogram), not guessed. JPEG/WebP compression and the marketing backgrounds
shift them by a few units, so they show the palette's character and its steps, not exact tokens.
Our current screens are in `ours/` (d3 split, d4 inbox, d5 project, d6 files, m1 to m3 mobile;
1440×900 and 390×844).

---

## 1. herdr (desktop, plus the Herdr mobile and tablet app)

Images: `og-herdr.png` (the real desktop app), the `*-tile.webp` showcase layouts (community themes
built on herdr; read them for structure only, not style), `appstore-0*.jpg` (iPhone), `appstore-w*.jpg`
(iPad), `mobile-*.webp`.

### Layout and window chrome
- A native macOS window: traffic lights, then the app icon and "Herdr" **inside the sidebar's top
  row**. There is no separate toolbar band. Search (⌕) and a sidebar toggle are small icons at the
  sidebar's top right.
- **Two columns.** The left sidebar (about 200 pt) is split vertically into two stacked lists:
  - **Spaces** (top): machines ("This computer", "macbook", "vps") as small grey group labels with
    `+ • ⌄` at the right; projects under them as rows.
  - **Agents** (bottom, its own header with a layers icon): the agents of the selected project.
- Right: a **tab strip** of agent tabs (harness icon + name + spinner/close), then the active
  terminal under a **one-line pane title** ("Claude Code ~/code/website", muted path).
- The terminal fills everything else. The content comes first and is almost the whole window.

### Panes and agents, density
- Project row: 16 pt rounded-square **letter avatar** in a per-project colour (teal W, orange C,
  blue P, green E, purple S), the name, then at the right a muted branch ("main", "master") and
  **one** status mark (a yellow dot, a blue spinner or a "Needs you" pill). Row height ≈ 22 pt, no
  separators, about 4 pt horizontal inset. The selected row is a rounded `#252629` fill.
- Agent row: harness icon (Claude crab / Codex) + task title + right-aligned age ("<1m", "4m") +
  spinner. Finished or idle rows are **dimmed** (lower-opacity text), not marked with a glyph.
- Splits (`herdr-layout-examples-code` tile): pane headers are one 20 pt line: icon, "Claude Code",
  muted cwd, and small icon buttons at the far right (spinner, split, zoom, ✕). No card or box
  around a pane, just a 1 px divider.

### Typography
- UI: a **proportional grotesk** (Inter or SF-like) at 11 to 12 pt: names regular, group labels 10
  to 11 pt muted, title case ("Spaces", "Agents"). **Not monospace.**
- Monospace is only in the terminal (SF Mono / JetBrains-like at 12 to 13 pt).
- Mobile: large-title style ("Inbox" about 34 pt bold) and 17 pt semibold row titles, with 13 pt
  secondary text beside them on the same line.

### Palette (sampled)
| Role | Hex | Where |
|---|---|---|
| window / sidebar bg | `#121316` (`#0E0F11` outside) | og sidebar, agent list |
| terminal bg | `#191C1E` / `#17191D` | og terminal |
| tab strip | `#181A1D` | og |
| selected row | `#252629` | og "website" row |
| divider | `#1F2023` | og sidebar/terminal edge |
| primary text | ≈ `#C5C7CC` | terminal |
| muted text | ≈ `#58595C` to `#A0A0A4` | labels, ages |
| needs-you pill | bg `#43382B` / `#3B3124`, text `#E1A24F` / `#C38637` (amber) | og + mobile inbox |
| diff deletion bg | `#4D2E33` | og terminal |
| unread / accent blue | `#80A5FC` / `#92B0E7` | mobile unread dot, tab bar |
| badge red | `#F24346` | tab bar count |
| mobile inbox bg / card | `#18191C` / `#1D1E22`, divider `#333438` | appstore-01 |
| light theme bg | `#EFF0F2` | appstore-07 |

Neutral, slightly cool greys with almost no hue. Colour is kept for avatars and status, and the
**attention colour is amber**, not red.

### Borders, surfaces, radius, shadows
- Surfaces step by luminance (`#121316` → `#191C1E` → `#252629`). Almost no visible borders: one
  hairline between sidebar and content, and none around lists.
- Radius: about 6 pt on rows and pills, about 4 pt on avatars, 12 to 16 pt on mobile cards. No
  shadows inside the app.

### Status and attention
- **"Needs you" is a text pill** in amber on a dark amber tint, on the row itself and in an iOS
  notification ("lumen-api · Fix CI **needs you**", in amber).
- Working is a **small blue spinner** (an activity indicator, not a glyph). Done-unseen is a
  **blue dot**. Idle is nothing; the row is dimmed.
- Mobile Inbox: grouped sections "Needs you / Done / Working / Idle". In Jump, the focused pane in
  a tab map has an **amber outline** and a "Needs you" tag.
- The status bar (VS Code-style tile): "◉ 4 agents working" and a **red "1 needs you" chip**.
- Empty states: none shown in the shots.

### What the mobile app does differently
- Bottom **floating pill tab bar** with two tabs (Inbox with a red count badge, Spaces), centred and
  not full-width. A settings gear sits in a circle at the top right.
- Inbox rows are **inset grouped cards** (`#1D1E22` on `#18191C`): avatar, **project bold +
  task title regular on one line**, machine on the second line, a pill or dot, the age, and `›`.
- Search field "Jump to a terminal…" at the top.
- The agent screen is a full-bleed terminal. Its header is a centred title (task) with
  "project · machine" and page dots under it, ‹ back on the left and a pane-map icon on the right.
- Under the terminal: a **floating key-bar capsule** ("esc ctrl alt tab ⇧tab ✥ ^C", paged with
  dots) plus two round buttons: keyboard and compose. Compose is a sheet with photo attach and
  voice ("Listening…").
- "Watch every pane of a tab": a 2-column grid of live pane thumbnails, with `+ Terminal` and
  `Rename` buttons under it.
- iPad: the desktop's sidebar (spaces + inbox) with the terminal on the right, and the same key
  capsule at the bottom.

---

## 2. Rex (desktop + mobile)

Images: `hero-window.webp`, `og.jpg`, `screenshot-mac.webp`, `twin-*.webp`, video posters
`agents-at-work-poster.webp` / `every-machine-poster.webp`, `hero-phone-dark.webp`, `rex-layer.webp`,
`capsules.webp`. The site shows mostly the **light** theme; the phone is shown in both.

### Layout and window chrome
- A macOS window with **tabs in the title bar** (Safari/Ghostty style): each tab is a rounded chip
  with an app icon (Claude Code orange, git green, Neovim blue, ⚠ yellow "Allow pnpm") and its
  title. Window actions (eye, ⌘, +) sit at the right of the same bar. **One bar, about 38 pt, for
  traffic lights + tabs + actions.**
- Splits inside a tab: each pane has a one-line title ("Claude Code ~/code/storefront") with tiny
  split/zoom icons at its right. Panes are separated by a hairline, with no boxes.
- Optional left sidebar (twin-1, agents-at-work): sections "Working" / "Done", each agent a
  **two-line card**: harness icon, **task title** bold, project muted, age at the right, then a grey
  **activity chip** ("Editing Pricing.svelte", "Applying manifests").
- Machine switcher (`every-machine-poster`): a popover menu grouped by machine ("This Mac", "Build
  Box", "Cloud VM", "MacBook") with ⌘1 to ⌘9 shortcuts and "New Session" / "Add Remote Host…".

### Panes, density
- Light theme: almost white everywhere (`#F9F7F8` / `#FCFCFC`, sidebar `#F6F6F6`). Terminal text is
  dark grey at about 11 to 12 pt mono, line height about 1.4.
- Sidebar rows are about 34 pt tall (two lines) with 8 pt gaps between cards. The lists are calm
  and roomy.

### Typography
- UI: SF Pro (system) 12 to 13 pt; section labels small grey ("Working", "Done"). Hero/marketing
  uses a large tight grotesk.
- Terminal: monospace, 11 to 12 pt.

### Palette (sampled)
| Role | Hex | Where |
|---|---|---|
| light window bg | `#F9F7F8` / `#FCFCFC` | hero-window, twin-1 |
| light sidebar | `#F6F6F6` / `#F8F9F9` | twin-1, hero-window |
| light selected/accent tint | `#B6BFD0` / `#AFC1D2` (blue-grey) | hero tab, sidebar selection |
| muted text | `#A2A3A3`, `#656667` | labels |
| dark phone bg | `#15171C` / `#111419` | hero-phone-dark |
| dark phone card | `#17191D` on `#15171C`, plus a lighter grouped-card fill | hero-phone-dark |
| Claude accent | `#D07856` / `#D76B46` (orange) | harness icons |
| attention | yellow `⚠` chip (Allow pnpm), mid `#E0B040`-ish | tab bar |

Neutral greys with **colour only in the app icons**. Rex relies on recognisable program icons
(Claude, git, Neovim, Docker, btop, K9s) as the main colour in lists.

### Borders, surfaces, radius, shadows
- Rounded chips (8 pt) for tabs; grouped inset cards (10 to 12 pt) on the phone; the window has
  the macOS shadow. Inside the app: **no borders except hairlines**, and surfaces step by tone.

### Status and attention
- A permission prompt becomes **its own tab** with a yellow warning icon ("Allow pnpm db:migrate?"),
  and a row with the same title on the phone. Attention is **a named item you can open**, not a
  coloured dot.
- The agents sidebar groups by state ("Working", "Done") and shows a live activity chip per agent.
- Done/idle get no glyph; the icon is enough.

### What the mobile app does differently
- One list **grouped by machine → project** ("Studio" › storefront / design-system; "staging-1" ›
  api / deploys), each project an inset card of **program rows**: icon + program + muted cwd +
  `›`. Section headers have `⊕` (new session) and `⌄` (collapse).
- Bottom: **floating round buttons**, not a tab bar: settings (left), and a capsule with search +
  filter plus an "eye" button (right).
- Light and dark versions look the same apart from the colours.

---

## 3. Ours vs. them (`ours/`)

| | herdr / Rex | jonggrang now |
|---|---|---|
| UI font | proportional system/Inter, mono only in terminals | **mono everywhere** (sidebar, inbox, headers, buttons) |
| Palette | neutral grey `#121316`/`#191C1E`/`#252629` | catppuccin `#11111A`/`#1E1E2E`/`#313244`, purple-tinted |
| Chrome | one bar (traffic lights + tabs) | toolbar + tab strip + pane title + agent header (3 to 4 bands before the text) |
| Pane header | 1 line, icon + name + cwd + tiny icons | 2-line header with badges, role, meter, 4 buttons, **plus** a duplicated pane-title row |
| Attention | amber "Needs you" pill / its own tab | red dot + red-bordered callout box over the terminal, red/pink badges in many places |
| Lists | avatars/program icons, title + age, dim when idle | glyph + mono name + mono columns (harness, model, meter) on every row |
| Inbox | grouped cards, one line of meaning | dense table with up to 8 columns and inline Yes/No/Esc/Mark unread/Open buttons |
| Mobile nav | floating pill with 2 tabs (Inbox, Spaces) | full-width 4-tab bar (Inbox, Board, Files, Machines) |
| Mobile key bar | floating capsule + 2 round buttons | full-width row of boxed keys |
| Status glyphs | spinner / dot / pill | many unicode glyphs (◐ ● ✕ ✔ ○ ◇), each needing its colour, some missing from fonts |

---

## Adopt for jonggrang

### Desktop
1. **Proportional UI font** (system or Inter) for all chrome: sidebar, tabs, headers, inbox, buttons,
   menus. Keep JetBrains Mono **only** inside terminals, diffs, ids/paths shown as code, and key hints.
2. **Neutral palette** in herdr's steps: `bg #121316`, `surface #191C1E` (terminal and content),
   `raised/selected #252629`, `hairline #1F2023`, text `#C5C7CC`, muted `#8A8B90`/`#58595C`. Keep
   catppuccin hues only for ANSI and for accents (blue `#80A5FC`, amber `#E1A24F`, red `#F24346`,
   green, teal).
3. **One top bar**: traffic lights/window controls, then tabs as rounded chips (harness icon +
   name + state), actions at the right. Fold the breadcrumb toolbar into it.
4. **Sidebar = Spaces + Agents** like herdr: machines as small grey group labels; projects as 22 pt
   rows with a **letter avatar** in a project colour, the name, and a muted branch/count at the
   right; agents as rows with harness icon + task title + age. Selected row: a rounded
   `#252629` fill. No tree twisties for single children, no borders.
5. **Pane header = one 24 pt line**: harness icon, agent name, muted task/cwd, and at the right
   small icon buttons (split, zoom, ⋯). Move badges, model, context meter and Approve/Prompt into
   the inspector or the ⋯ menu. No second title row.
6. **Attention = amber "Needs you" pill** on rows/tabs. A pending confirm is shown **in the pane
   header (or as a named tab/row you can open)** with Yes/No, never as a red box over the terminal.
   Use red only for failures/errors and the count badge.
7. **Status**: working = small blue spinner; done-unseen = blue dot; idle = nothing, with the row
   dimmed; needs-you = amber pill; failed = red text/pill. Fewer glyphs, and every one is in the
   bundled fonts.
8. Inbox as **grouped sections** (Needs you / Done / Working / Idle) of simple rows: avatar, bold
   project + task title on one line, machine muted under it, pill/dot, age, `›`. Actions show
   on hover or on the selected row only.
9. Spacing: 8 pt grid, 6 pt radius on rows/pills, 10 to 12 pt on cards, **no shadows**, hairlines only
   where surfaces meet.

### Mobile
1. **Floating pill tab bar** with 2 to 3 tabs (Inbox, Spaces/Machines, maybe Board), red count badge,
   centred above the home indicator. Settings as a round button at the top right.
2. **Large title** ("Inbox", 34 pt bold) + a rounded search field ("Jump to an agent…").
3. **Inset grouped cards** (`#1D1E22` on `#18191C`, 12 to 16 pt radius) with 56 to 64 pt rows: avatar,
   bold name + regular title, machine under it, pill/spinner/dot, age, chevron.
4. Agent screen: full-bleed terminal; centred title with "project · machine" and page dots; ‹ back
   and pane-map icon. **Floating key capsule** (esc ctrl alt tab ⇧tab ✥ ^C) + round keyboard and
   compose buttons.
5. Approve: a notification-style amber banner ("worker-2 · session-store **needs you**") at the
   top, with the terminal's own Yes/No still visible. Large Yes/No only in a bottom sheet, never
   over the text.
6. Pane map as a 2-column grid of live thumbnails; the pane that needs you is outlined in amber.
7. Spaces tab like Rex: machine → project inset cards of agent/program rows with icons and `›`.

## Avoid
- **Monospace for UI text.** It is the main reason our screens look like a TUI clone.
- Catppuccin's purple-blue backgrounds (`#1E1E2E`/`#313244`) for chrome; they make everything look
  tinted and low-contrast next to herdr's neutral greys.
- **Stacked bands** before the content (toolbar + tab strip + pane title + 2-line agent header +
  callout): the d3 split shows 4 bars per pane.
- Red as the general attention colour (pink badges, red borders, red dots everywhere). Keep red
  for errors.
- **Columns of metadata on every row** (harness badge, model, meter, role) in Inbox and project
  lists. Show one meaningful line plus an age.
- Floating controls over terminal text (A−/A+ bars), and boxed key buttons edge-to-edge.
- Bordered cards inside bordered panels (Machines page, Files tabs); use tone steps instead.
- Unicode status glyphs that need a fallback font (tofu risk) or that read differently on each
  surface.
- Full-width 4-tab bottom bar on mobile with Files/Board as top-level tabs. Reach them from the
  project instead.

# v3 screenshot check: the real app (mock data) compared with the Pencil mockups

How these were taken: `JG_MOCK=1 GDK_BACKEND=x11 nsh run --port 8917` in `app/` on a private
`Xvfb :117 -screen 0 1440x900x24`. Clicks and resizes went through `xdotool`, and the captures came
from `import -window root` (phone shots were cropped to `390x844+0+0`). The run used HEAD `92253b0`
plus the uncommitted overlay and settings changes in the shared checkout (Palette, entries, settings).

| Screenshot (this folder) | Mockup (`../v3/`) |
|---|---|
| desktop-main.png: the "app · team" tab | desktop-main.png |
| desktop-inbox.png | desktop-inbox.png |
| desktop-files.png: Form.tsx selected | desktop-files.png |
| desktop-project.png: the "app" space page | none (compared with system-components) |
| desktop-board.png | none |
| desktop-cmdk.png: Ctrl+K | none |
| mobile-01-machines.png | mobile-01-machines.png |
| mobile-02-agent-terminal.png: worker-1 | mobile-02-agent-terminal.png |
| mobile-03-needs-you.png: worker-1's sheet | mobile-03-needs-you.png (shows worker-2) |
| mobile-04-files-changes.png | mobile-04-files-changes.png |
| mobile-05-inbox.png | none |
| mobile-project.png, mobile-palette-empty.png | extras: problems found along the way |

## What matches

- Overall palette: the near-black surfaces, the raised cards, the amber "Needs you" pill, the red "Failed" pill, the
  blue done dot and the spinner glyph are all in the v3 colours.
- Top bar: logo, tab chips with status pills, "+", the search field on the right and the two layout
  toggles are in the right order and size. The status bar counts (working · done · failed · needs
  you) match the mockup's right-hand cluster.
- Sidebar structure: Inbox/Board/Files, Spaces with machine headings, and an Agents footer with
  status pills.
- Inbox: groups (Needs you / Failed / Done / Working), the expanded first card with a mono prompt
  box and Yes/No/Open pane, and the "Mark all read" header all follow the mockup. Phone inbox reuses
  it cleanly.
- Files: Changes header with +/- totals, the Working tree/By task/Commits segment, the per-task
  group header, M/A file badges, the committed list with blue short hashes, the Unified/Split toggle
  plus "Open in editor", and the footer "worker-1 leases src/login/** · Open worker-1 ›" are all
  there. Diff colours (red/green row tint, hunk header in blue) match.
- Phone: large-title Machines, the search field, host → project → agent cards, the floating pill
  nav, the terminal key capsule (esc ctrl alt tab ⇧tab ^C + keyboard + pencil), the Prev / 1 of 4 /
  Next pager on Files, and the amber full-width "Yes" on the needs-you sheet all follow the mockups.
- Box-drawing in the permission dialogs renders (no tofu); ● and └ render.

## Differences, worst first

1. **Desktop main: every pane has two headers.** The old pane title bar (`◆ lead … w1:p1`) still sits above
   the new v3 one-line header (`C lead no task · ~/code/app ⟳ ▯ ⤢ ⋯`). Each pane also keeps the old
   `› Prompt worker-N…` input bar at its foot. The mockup has a single header and no prompt bar, so
   each pane loses about 60px and the split looks cluttered. (desktop-main.png)
2. **Desktop main: the layout differs from the mockup.** The app shows four panes (lead on the
   left; worker-1, worker-2 and worker-3 stacked on the right). The mockup has worker-1 on the left
   and worker-2 above reviewer on the right. That may be a mock-data difference, but with three
   stacked panes each is too short to read.
3. **Phone terminal lines do not wrap; they are clipped at the right edge.** Examples are
   `jonggrang - task_note (MCP)(text: "form, validati`, `Working… (88s · ↑ 14.0k tokens · esc to interrupt`
   and the permission box's right border. The mockup reflows the text to the 390 width.
   (mobile-02, mobile-03)
4. **The terminal cursor is drawn in the wrong cell.** A hollow block sits on the 3rd column of
   `Allow Bash(…)? (y/n)` ("Al▯ow") instead of after `(y/n)`. It covers a letter on desktop and
   phone alike. (desktop-main worker-2 pane, desktop-inbox right pane, mobile-02)
5. **Ctrl+K at phone width is empty.** After resizing to 390 with the palette open, it shows only
   "Jump to…" and the hint row over an empty full-height sheet with no results. On desktop the same
   palette lists Needs you / Agents / Shells / Tasks. (mobile-palette-empty.png)
6. **Phone agent screen keeps the pill nav.** Inbox | Machines floats under the key capsule on the agent
   screen, which the mockup does not show. It takes about 80px from the terminal and stacks two
   floating bars. On Files the Prev/Next pager and the pill nav stack the same way. (mobile-02,
   mobile-04)
7. **The needs-you banner and sheet are styled differently.** The banner is a flat brown block that
   reads "worker-1 needs you / Login form", with no bell icon and no age, and it is not the rounded
   amber capsule of the mockup. The sheet has no grab handle. The "Needs you" pill appears twice (left and
   right of the title). The command box shows the raw `Allow Bash(…)? (y/n)` line rather than the command
   plus its description, and the actions are Yes / No (plain text) where the mockup has
   "Yes, run it" / "Always allow rm" / "No" buttons. The dim backdrop also covers the header.
   (mobile-03)
8. **Agent avatars are grey, not coloured.** The mockup draws harness avatars as tinted squares
   (Claude orange-brown `C`, Pi slate `π`). The app shows neutral grey squares with a white letter
   in Machines, the project page and the Inbox meta line. The api-worker avatar shows only `·`.
   Project badges are amber/blue squares, where the mockup uses teal for app. (mobile-01,
   desktop-project, sidebar)
9. **Icons are Unicode stand-ins.** The sidebar uses ▭ ▦ ▤ for Inbox/Board/Files, the top bar ⌕ ◧
   and the ◫ ◨ layout toggles, and phone headers ⌕. The mockup has drawn line icons (tray, kanban,
   file, magnifier, sidebar). The glyphs are tiny, sit low on the baseline and look unfinished
   next to the labels. They are not tofu, but they are the most visible font problem.
10. **Inbox first card overlaps when expanded.** The title is truncated to "Session st…" because the
    row's hover actions (`sonnet-5-5  Esc  Mark unread  Open`) stay visible on the expanded
    card without hover and squeeze it. The mockup shows the full title, the meta "waiting 1m" and
    a right-aligned age. Ages ("1m", "12m") are missing on most desktop inbox rows. (desktop-inbox)
11. **Phone Machines header.** The settings gear sits on its own row above the title, and a separate
    "+" button sits next to the title. The mockup puts one gear button beside the large title, with
    no "+". The result is ~40px of empty band at the top. Agent subtitles also lack the
    " · 4m" age suffix. (mobile-01)
12. **Phone Files layout.** The header is a left-aligned "‹ Files · app ⌕" bar, not the mockup's
    centred "Changes / app · devbox · main" with a ⋯ button. The segmented control touches the header
    border. A commit field and a large, washed-out blue "Commit" button sit between the list and the diff
    (the mockup has none on phone). The file rows show staged/+/- controls. The diff shows only the
    selected file where the mockup scrolls through all files continuously. (mobile-04)
13. **Desktop Files spacing.** The column split is narrower (the list is ~320 wide against ~340 in the
    mockup). The file list is ordered staged-first, not by change. The diff line height looks
    right, but long code lines run to the edge with no right padding. The bottom-left Commit block
    (message + Commit button) is not in the mockup. (desktop-files)
14. **Sidebar details.** The space rows lack the right-aligned "main · 6" on api, and the mockup's
    "ops — no agents" row under mac-mini is missing (mac-mini shows only "· control"). Agent footer rows
    truncate the task names hard ("Sess…", "Indonesi…") because the pill takes the space. The mockup
    widens the sidebar to 288 where the app uses 240. The idle rows (lead, reviewer) are dimmed to
    near-invisible. (all desktop shots)
15. **Project page (desktop).** The content is capped at ~710px and left-aligned, so the right ~40%
    of the window is empty while the header links (Board/Files/Memory) sit at the far right. The
    "Approve" button is a bright solid blue that no other v3 primary button uses. Section labels
    are in uppercase (NEEDS YOU, AGENTS), while the rest of v3 uses sentence case ("Needs you 2").
    The phone version truncates "on devbox…" to "on…" and its Approve button is oversized (≈92×44
    next to a 20px row). (desktop-project, mobile-project)
16. **Ctrl+K (desktop).** The palette is centred vertically (top ≈260px) instead of near the top.
    "Open as split" floats outside the panel, under its bottom-right corner, like a stray tooltip.
    The section labels are uppercase too. (desktop-cmdk)
17. **Board.** No mockup to compare with. The rows look sparse: the 1440-wide rows carry only an id
    and a title on the left and a pill or spinner on the far right. The "queued" status is plain grey
    text, not a pill. The "New task" button is the same bright blue as on the project page.
    (desktop-board)
18. **Small type and colour points.** The active tab label is italic in some states ("*Inbox*",
    "*Files*", "*Board*", "*app*"); the mockup is upright. The top-bar shortcut hint reads `Ctrl+K`
    in mono on Linux, against the mockup's `⌘K` chip (expected on Linux, but the chip is wider).
    The Inbox count badge is a dark red square with red text, not the mockup's solid red circle
    with white text.

## Notes for the lead

- Items 1, 3, 4 and 5 look like bugs rather than styling; they hurt every screen they appear on.
- The mock data moves on its own: worker-1 turned "Needs you" while I was capturing. That is why
  mobile-03 shows worker-1's prompt, not worker-2's as in the mockup.

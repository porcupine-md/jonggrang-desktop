# v3 re-check: the real app (mock data) after the v3fix tasks, compared with the mockups

How these were taken: `JG_MOCK=1 GDK_BACKEND=x11 nsh run --port 8931` in `app/` on a private
`Xvfb :131 -screen 0 1440x900x24`. Clicks and resizes went through `xdotool`, and the captures came
from `import -window root` (phone shots cropped to `390x844+0+0`). The run used HEAD `75e9701`
(after v3-icon-adoption), plus whatever was uncommitted in the shared checkout at the time
(MemoryView, inbox, machines and Mobile.tsx had local changes).

The screens are the same set as `../app-v3/`. `mobile-palette.png` replaces `mobile-palette-empty.png`.
The mock data moves on its own, so counts differ between shots: worker-1 turns "Needs you" partway
through.

## Status of each item in ../app-v3/REPORT.md

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Two headers per pane, prompt bar at each pane's foot | **Partly fixed** | One header per pane now. The `› Prompt worker-N…` bar is still at the foot of the bottom-left pane in a split (worker-1, desktop-main) and of the single pane next to Inbox (worker-2, desktop-inbox). The right-hand split panes no longer have it. |
| 2 | Desktop split layout differs | **Fixed** | worker-1 is on the left, with worker-2 above reviewer on the right, as in the mockup. |
| 3 | Phone terminal lines clipped, no wrap | **Partly fixed** | Text soft-wraps now (mobile-02, mobile-03). Continuation lines start at column 0, not under the text, and the permission box still keeps its source width. Its right border and the end of `differently (` are cut off. Desktop panes still clip long lines (see new item A). |
| 4 | Cursor drawn in the wrong cell | **Fixed** | The cursor sits after `(y/n)` on desktop and phone. |
| 5 | Ctrl+K empty at phone width | **Fixed, new overlap** | The phone palette now lists results. Task rows with a status pill overlap their text (see new item B). The palette also still stays open across a resize. |
| 6 | Pill nav on the phone agent screen and Files | **Fixed** | The agent screen and Files show no pill nav. Files shows only the Prev / 1 of 4 / Next pager. |
| 7 | Needs-you banner and sheet styling | **Mostly fixed** | Rounded amber banner with a bell and an age, a grab handle, one "Needs you" pill, the command in a box, and an amber full-width "Yes, run it" are all there now. Still missing: the description line under the command, the "Always allow rm" button (No spans the width instead), and the `No sends esc` hint, which reads `No sends n`. |
| 8 | Grey avatars | **Fixed** | Claude avatars are orange-brown `C` and Pi avatars are slate `π`. api-worker still shows a grey `A`, probably because the mock has no harness for it. The api project badge is blue where the mockup uses amber. |
| 9 | Unicode stand-in icons | **Fixed** | Drawn line icons everywhere I looked: the sidebar, the top bar, the phone headers, the gear and the machine icons. |
| 10 | Inbox first card squeezed; ages missing | **Fixed** | Full titles, with ages on every row. Some rows now show a model name ("sonnet-5-5", "gpt-5.5-codex") that the mockup does not have. |
| 11 | Phone Machines header, missing ages | **Partly fixed** | One gear sits beside the large title, with no "+". Agent subtitles still have no ` · 4m` age suffix; they show the agent's last line instead of the mockup's short activity. Rows are not sorted needs-you first. |
| 12 | Phone Files layout | **Fixed** | Centred "Changes / app · devbox · main" header with ⋯, a Changes · 4 / By task / Browse segment, no commit field, and a continuous scroll through all files. |
| 13 | Desktop Files spacing and commit block | **Mostly fixed** | The commit block is gone and the list column is ~340 wide. The header now crams a truncated `Commit…` button and three icons next to the +17 −2 totals (the mockup has only the totals). |
| 14 | Sidebar details | **Partly fixed** | The sidebar is ~288 wide and footer rows show more of the task name. `main · 6` appears on app only on some screens: it is missing in desktop-main and desktop-inbox, and api never shows `main`. The "ops — no agents" row under mac-mini is still missing. Idle rows (lead, reviewer) are still very dim. |
| 15 | Project page width, Approve, uppercase labels | **Mostly fixed** | Full width, with sentence-case "Needs you 1" / "Agents 6". On phone, "on devbox · main · …" is no longer truncated and Approve is a normal size. Approve is still a solid light-blue button that no mockup uses. |
| 16 | Ctrl+K position, stray "Open as split", uppercase | **Fixed** | The palette sits near the top, "Open as split" is inside the footer, and the labels are in sentence case. |
| 17 | Board rows sparse, queued not a pill | **Fixed** | Rows carry an id, an agent and a dependency line, and "Queued" is a pill. "New task" is still light-blue solid. The footer label `AGENTS` is uppercase. |
| 18 | Italic tab labels, Ctrl+K chip, inbox badge | **Partly fixed** | Tab labels are upright now. The inbox count is still a dark-red square with red text, plus a separate "1 done" chip, where the mockup has a solid red circle with white text (sidebar and phone pill nav). |

## New differences, worst first

A. **Desktop panes do not wrap, and the permission box breaks.** Long lines are clipped at the pane edge, for
   example `expect(…).toBe('Wrong email or pa` and `the form c` (desktop-main left pane). In worker-2's
   pane, the Bash-command box is wider than the pane: its right border and the `tests|` text run off
   the edge (desktop-main, desktop-inbox). The mockup reflows the text and draws the box inside the pane.
B. **Phone Ctrl+K: status pills overlap the task text.** In the Tasks section, "Needs you" and "Failed"
   pills render at the row's left edge, cut off and on top of the id ("eeds you api-auth…",
   "Failed ci-cache…"). The agent rows above are fine. (mobile-palette)
C. **A new needs-you toast is red and mono.** "worker-1 needs you · Open ×" appeared top-right on
   desktop in a monospace font, with a red border and a red dot. Needs-you is amber everywhere else, and
   chrome text uses the UI font. (desktop-cmdk)
D. **Phone Inbox header differs from phone Machines.** On Inbox the gear sits on its own row above the
   large title, with a large "Mark all read" beside the title. This is the same ~40px band that was fixed on
   Machines. Titles truncate hard ("Host confirm: pa…"). (mobile-05)
E. **Wrapped lines start at column 0.** In the phone terminal and the phone diff, a wrapped line continues
   under the line-number and ± gutter, not under the code. The diff hunk header is also clipped
   (`LoginForm() {` loses its end). (mobile-02, mobile-04)
F. **Desktop diff colours.** In the pane's inline diff (desktop-main), the `+` lines are plain white text
   and only `-` is tinted. The mockup has green `+` lines. The Files view diff is correct.
G. **Small points.**
   - The "app · team" tab shows a pencil (rename) icon while it is active.
   - Pane headers show the full `/home/me/code/app` where the mockup has `~/code/app`.
   - The desktop status bar reads "devbox · app" on some screens and "devbox · app · main" on others.
   - Ctrl+K opens with the second row (worker-2) highlighted, not the first.
   - The Agents footer order in the sidebar changes from screen to screen as statuses change, so rows
     jump.

## Notes for the lead

- The main remaining issues are A (desktop wrap and permission box) and B (pill overlap in the phone
  palette). Both look like bugs rather than styling.
- The rest of item 1 (prompt bar still on some panes) may be intended for the focused pane. If not,
  it is a small follow-up to v3fix-pane-chrome.

# STABLE bug bash: every existing screen

Task `stable-bugbash`. This is a log only, with nothing fixed here: the lead turns these into fix tasks.

**Setup.** This is a real-host session on a throwaway project (`jgbb-270101-204051-23431`). The team was
a claude:haiku lead and two workers started with `up --ask`, plus a reviewer with no pane. The app ran
from the live checkout (HEAD 9ec44b6/5c5490e, 20:41–20:50) under Xvfb in a 1280x800 window with the
dark theme. The protocol isolated only XDG_DATA_HOME. `~/.config/jonggrang-desktop` was backed up and
restored, and its sha256 verified OK. Screenshots are in `design/stable/bugbash/`, named `NN-*.png`
below.

**e2e-real runs.**
- Start: `bugbash/e2e-start/report.md`, **14/14 PASS** (20:30).
- End: `bugbash/e2e-end/report.md`, **14/14 PASS** (21:02, HEAD 0140557).
- Two earlier end runs (20:50 and 20:51, in `bugbash/e2e-end-wip-fail/`) failed flow 1. Open app did
  nothing and `lastOpened` was never saved. They ran against another agent's *uncommitted* store/shell
  WIP, which was committed at 20:53 as `stable-robustness`. The run after that commit passed, so this
  is not logged as a bug.
- Both passing runs note again that after Stop the host keeps reporting the worker `working`.

Severity: **P0** breaks a core flow, **P1** is wrong or stale state or a broken feature, **P2** is jank,
layout or wording.

## Summary

| id | screen | severity | title |
|---|---|---|---|
| BB-01 | Agent / busy state | P1 | A running agent shows "Done", no Stop button, and Esc doesn't stop it |
| BB-02 | Drawer / palette | P1 | After Approve the task stays "in review" in the app (drawer, palette) |
| BB-03 | Agent / approval card | P1 | The 1/2/Esc digit shortcuts never work: the card can't get focus |
| BB-04 | Agent / split | P1 | Split at 1280 wide is unusable: both inspectors stay open, columns ~140 px |
| BB-05 | Split / palette | P1 | Ctrl+\ opens the plain palette: Enter on the first row approves a task |
| BB-06 | Board | P1 | "lead is planning · N tasks so far" banner never clears |
| BB-07 | Inbox | P1 | Reviews shows 0 with 2 tasks in approval; a task in approval is listed as done |
| BB-08 | Composer | P1 | Stop and Send buttons overflow the composer's right edge |
| BB-09 | Settings | P1 | Settings unreachable: Ctrl+, does nothing, no palette command, ≡ opens nothing |
| BB-10 | Toasts | P2 | Spurious "worker-1 finished" toasts; toasts cover the inspector and columns |
| BB-11 | Sidebar | P2 | The footer's "local socket · 601 ms" never updates; row times stuck on "now" |
| BB-12 | Inspector / drawer | P2 | Checks disagree: Leases step empties after the gate; Commit clipped |
| BB-13 | Agent header | P2 | Header chip says "Done" for a task waiting in approval |
| BB-14 | Drawer | P2 | Gate log tab shows a raw host error for a passed task |
| BB-15 | Drawer | P2 | Conversation tab: raw `<pasted_content>` kickoff, whole idle session shown |
| BB-16 | Drawer | P2 | Activity empty for a task that moved during the session (after a reload) |
| BB-17 | Drawer | P2 | "Hover a changed line to comment" shown on tabs without lines |
| BB-18 | Board | P2 | Filter switches All → Ongoing by itself when the first tasks arrive |
| BB-19 | Board | P2 | Kanban card truncates the assignee to "wor…" beside the Needs you chip |
| BB-20 | Board | P2 | Kanban: the Done column is clipped at 1280 wide |
| BB-21 | Board | P2 | Kanban → List shifts the whole toolbar; List has no column headers |
| BB-22 | Approval card | P2 | Reason text joins two sentences without a period |
| BB-23 | Approval card | P2 | "waiting Ns" ticks every 15 s |
| BB-24 | Shortcut sheet | P2 | Sheet says 2 = "Allow for session"; the card's 2 is "Auto mode" |
| BB-25 | Recipient picker | P2 | Ctrl+N numbering differs from the palette/sidebar; offers the pane-less reviewer |
| BB-26 | Inspector | P2 | Raw model id "claude-haiku-5-5" vs "Haiku 5.5" in the composer |
| BB-27 | Inbox | P2 | Clicking a done-task row opens the agent, not the task drawer |
| BB-28 | First run | P2 | Selecting a project row shifts its "N agents · running" text left |
| BB-29 | Shell (dev) | P2 | After the dev "Update ready · Reload" the Board under an open drawer became Inbox |
| BB-30 | app.log | P2 | Warnings: signal written inside an effect (3 places), unknown class `flex-grow` |
| BB-H1 | Host | to lead | Sessions after fresh_after_task run with bypass permissions despite `up --ask` |
| BB-H2 | Host | to lead | team_status reports a worker `idle` while it runs a command (and `working` after Stop) |

---

## P1

### BB-01: A running agent shows "Done", no Stop button, and Esc doesn't stop it
- **Screen:** agent workspace (header, composer, sidebar row, palette)
- **Repro:** After a worker finished a task, open it and send "Run this exact command and then tell me
  DONE: python3 -c 'import time; time.sleep(40)'". Then type a second message and press Enter.
  Then press Esc.
- **Expected:** the header and sidebar show Working, the composer shows Stop, and Esc (shortcut sheet:
  "Stop the agent") interrupts.
- **Actual:** the second message is queued ("sends when worker-1 is free"), so the app knows the agent
  is busy. But the header chip says **Done**, the sidebar row says "notes-todo done" with a green dot,
  the palette lists worker-1 as Done, and the composer shows the Send arrow with no Stop button. Esc
  only blurs the composer: the Terminal tab shows the command still running ("26s").
- **Note:** host `team_status` reports the worker `idle` during the command (BB-H2), and the app shows
  that status. The queue decides from another signal, so the app shows two different states at once.
  It should derive busy from the same signal the queue uses, or from `last_tool` / the pane.
- **Shots:** 28-queued.png, 29-esc-stop.png, 30-terminal.png, 31-palette.png

### BB-02: After Approve the task stays "in review" in the app
- **Screen:** task drawer, palette
- **Repro:** Board → open hello-txt (in review) → Activity tab → Ctrl+Enter (Approve).
- **Expected:** the drawer moves to done: Review ✓, no Approve or Reject buttons, and the status chip
  becomes done. The palette stops offering "Approve hello-txt".
- **Actual:** the host has it done, and Activity shows "review approved · operator" and "task done".
  But the drawer still shows the Review spinner and the Approve / Reject buttons 6 s later. After
  closing it, Ctrl+K still lists **"Approve hello-txt"** as the first command two minutes later. The
  app's task record isn't refreshed after the approve call.
- **Shots:** 24-approved-key.png, 25-approved-later.png, 31-palette.png, 33-split-picker.png

### BB-03: The approval card's digit shortcuts never work
- **Screen:** agent workspace, approval card
- **Repro:** open an agent with a pending permission prompt (sidebar "Wants to run …"). Press 1. Click
  the card body, then press 1. Press Tab, then press 1.
- **Expected:** 1 = Allow once, 2 = the second option, as the buttons' key chips and the shortcut sheet
  say.
- **Actual:** nothing happens in any of the three cases, and the card never shows its focus border
  (`focus:border-primary`). The card is `focusable` and handles digits in its own `onKeyDown`, but
  nothing gives it focus: not opening the page, not a click, not Tab. Only the mouse works.
- **Shots:** 10-after-key1.png, 11-after-click-key1.png

### BB-04: Split at 1280 wide is unusable
- **Screen:** agent workspace, split
- **Repro:** on worker-1, press Ctrl+\, type worker-2, press Enter.
- **Expected:** two readable panes, with the inspector hidden or shared.
- **Actual:** each half keeps its own inspector (~310 px), so each conversation is a ~140 px column with
  about one word per line. The headers lose the agent name, and the "Done" chip overlaps the task id
  ("notes-1", "count-s"). The Terminal tab and the header icons are clipped. The composer footer
  overflows: the @ button sits outside the box.
- **Shot:** 34-split.png

### BB-05: Ctrl+\ opens the plain palette, where Enter approves a task
- **Screen:** palette in split mode
- **Repro:** on an agent page with tasks in review, press Ctrl+\.
- **Expected:** a picker scoped to agents ("Split with…"), so Enter splits with the top agent.
- **Actual:** the normal palette opens with "Approve hello-txt" as the highlighted first row, so Enter
  approves a task instead of splitting. The same stale item from BB-02 appears here too.
- **Shot:** 33-split-picker.png

### BB-06: The "lead is planning" banner never clears
- **Screen:** Board
- **Repro:** send the goal from "What should the team build?" and wait until the lead has added its
  tasks and gone idle.
- **Expected:** the banner goes away, or says the lead is done planning.
- **Actual:** "lead is planning · 3 tasks so far" stays for the rest of the session (over 6 min), in
  Kanban and List, while the lead row says "Waiting for you" and the host says idle.
- **Shots:** 08-board-30s.png, 16-board-review.png, 26-list.png

### BB-07: Inbox Reviews count is 0 with two tasks in approval
- **Screen:** Inbox
- **Repro:** with count-sh and notes-todo in `approval` and hello-txt done, open the Inbox
  (Ctrl+Shift+I).
- **Expected:** Reviews 2 (or the reviews listed somewhere), and a task in approval not labelled done.
- **Actual:** the tabs read "All 1 · Needs you 0 · **Reviews 0** · Failed 0". The only row is notes-todo,
  under "DONE · UNREAD", though it waits in approval. count-sh isn't listed at all. The header says
  "1 done unread".
- **Shots:** 18-after-reload.png, 36-inbox.png

### BB-08: Stop and Send buttons overflow the composer
- **Screen:** agent composer
- **Repro:** (a) while an agent works, the footer shows Stop with its key chip. (b) When the mode chip
  reads "Bypass permissions" (a longer label), the footer shows the Send arrow.
- **Expected:** the footer row shrinks or truncates and stays inside the composer.
- **Actual:** (a) "Stop" and its key chip run past the composer's right border and are cut off by the
  inspector. (b) The round Send button sits on or past the border.
- **Shots:** 12-allow-clicked.png, 14-lead-open.png, 28-queued.png

### BB-09: Settings unreachable
- **Screen:** shell
- **Repro:** press Ctrl+, (menu.ts `settings: "mod+,"`). Then try Ctrl+K and type ">settings". Then
  click the ≡ button at the top left, and the "This computer" footer.
- **Expected:** Settings opens.
- **Actual:** nothing opens. The palette says "No matches". The ≡ button opens no menu, and no new X
  window appears. The footer isn't clickable.
- **Caveat:** this was under Xvfb with no window manager, so a GTK popup menu may not map there. But
  Ctrl+, and the palette command don't depend on a window manager. Machines settings weren't changed,
  per the protocol.
- **Shots:** 37-settings.png, 38-menu.png, 39-machines.png

## P2

### BB-10: Spurious and covering toasts
- **Repro:** click Trust all on the Board. Later, approve a task from the drawer.
- **Actual:** a "worker-1 finished · Open" toast appears right after Trust all, though worker-1 had only
  booted (Idle, no task). It appears again when a different task is approved. worker-2 never gets one.
  Toasts sit at the top right over the Blocked column header and over the agent inspector's task
  description, for several seconds.
- **Expected:** a toast only when an agent finishes a turn that did work, placed so it doesn't cover
  content.
- **Shots:** 05-trust-after.png, 08-board-30s.png, 09-worker2-approval.png, 25-approved-later.png

### BB-11: Stale sidebar numbers
- **Actual:** the footer reads "This computer · local socket · 601 ms" for the whole 10-minute session.
  First run measured 9 ms, so this looks like a value captured at connect time. The agent rows keep
  "now" as their time for minutes (worker-2 "count-sh done · now" 6 min after it finished; lead
  "Waiting for you · now").
- **Shots:** 03 to 41 (footer); 36-inbox.png

### BB-12: The inspector's and drawer's checks disagree
- **Actual:** in the agent inspector, once the gate passes and leases are released, the "Leases" step
  goes back to an empty circle. The drawer shows Leases ✓ for the same task. The drawer's order
  "Review (spinner) › Commit ✓" reads as if the commit came after the review. The inspector's last
  step is clipped ("Commi").
- **Shots:** 09-worker2-approval.png, 13-allow-after.png, 17-drawer.png

### BB-13: Agent header chip says "Done" for a task in approval
- **Actual:** after the gate passes, the agent header's task chip reads "Done" while the task waits in
  approval (the inspector shows Review running).
- **Expected:** "Review" or "Waiting for review".
- **Shot:** 13-allow-after.png

### BB-14: Gate log tab shows a raw host error
- **Repro:** drawer of a task whose gate passed → Gate log tab.
- **Actual:** "Not found: no gate log for task hello-txt" under the gate command.
- **Expected:** the log, or a friendly "the host keeps no log for a passed gate".
- **Shot:** 21-drawer-gatelog.png

### BB-15: Drawer Conversation tab
- **Actual:** the tab shows the worker's whole session from the kickoff, including idle "no task ready"
  turns, not the part about this task. The kickoff renders as raw `<pasted_content id="d7a4">…</pasted_content>`
  text in a user bubble with an empty band at its top. The agent Conversation collapses the same
  message to "jonggrang · kickoff".
- **Shot:** 22-drawer-conv.png

### BB-16: Drawer Activity is empty
- **Actual:** "No events for this task since the app connected" for a task that was created, claimed
  and passed its gate while the app was open. A dev reload came in between, and the log apparently
  starts over on every reconnect or restart.
- **Expected:** the task's history (the host has it), or wording that says why there is none.
- **Shot:** 23-drawer-activity.png

### BB-17: Comment hint on tabs without lines
- **Actual:** the drawer footer's "Hover a changed line to comment" shows on Overview, Conversation,
  Gate log and Activity. It only applies to Changes.
- **Shot:** 17-drawer.png

### BB-18: Board filter changes by itself
- **Actual:** with no tasks the segmented control was on All. When the lead's first tasks arrived it
  switched to Ongoing without any input, which hides Done (and the Done column).
- **Shots:** 07-goal-sent.png → 08-board-30s.png

### BB-19: Kanban card truncates the assignee
- **Actual:** the Doing card shows "wor…" because the "Needs you" chip takes the row, although the card
  has room (the title fits on one line).
- **Shot:** 08-board-30s.png

### BB-20: Kanban Done column clipped at 1280 wide
- **Actual:** the 5th column (Done) is cut at the window edge ("Approved and…"), with no visible
  horizontal scroll cue.
- **Shot:** 03-board-open.png

### BB-21: Kanban → List shifts the toolbar
- **Actual:** List adds a sort button, which shifts every toolbar control left and shortens the project
  name ("jgbb-270101-…" → "jgbb-27…"). List rows have no column headers (id, title, assignee, gate,
  commit, age).
- **Shot:** 26-list.png

### BB-22: Approval reason wording
- **Actual:** "Make count.sh executable and run the gate check Quoted text in this command can't be
  checked before it runs · cwd …". The agent's description and the Claude warning are joined without a
  period.
- **Shots:** 09-worker2-approval.png, 15-lead.png

### BB-23: The approval "waiting" timer is coarse
- **Actual:** it reads 28s → 43s → 58s: it updates every 15 s.
- **Shots:** 10-after-key1.png, 11-after-click-key1.png

### BB-24: Shortcut sheet vs card
- **Actual:** the sheet's Approvals group says 2 = "Allow for session" and 3 = "Always allow". The card
  for a Bash prompt offers "Auto mode" on 2 and has no 3.
- **Shots:** 35-shortcuts.png vs 09-worker2-approval.png

### BB-25: Recipient picker numbering
- **Actual:** the composer's "Send to…" picker numbers the agents lead Ctrl+1, reviewer Ctrl+2,
  worker-1 Ctrl+3, worker-2 Ctrl+4. The palette and sidebar use lead 1, worker-1 2 (Ctrl+2 opened
  worker-1). The picker also offers the reviewer, which has no pane and can't take a message.
- **Shot:** 41-recipient.png

### BB-26: Raw model id in the inspector
- **Actual:** the inspector's Model row says "claude-haiku-5-5", while the composer chip says
  "Haiku 5.5".
- **Shot:** 15-lead.png

### BB-27: Inbox done row opens the agent
- **Actual:** clicking the "notes-todo · Create notes/todo.md…" row opens worker-1's agent page.
- **Expected:** the task's drawer, as the row is a task.
- **Shot:** 36-inbox.png

### BB-28: First run row layout shift
- **Actual:** selecting a project row adds the check mark and pushes that row's "N agents · running"
  ~22 px left.
- **Shots:** 01-first-run.png (KOKO selected) vs. the same list with jgbb selected (not saved)

### BB-29: Dev reload changes the route (dev only)
- **Actual:** with the drawer open over the Board, clicking the dev server's "Update ready · Reload"
  pill brought the app back with the drawer still open, but with Inbox under it instead of Board.
  Users don't see this pill, but relaunch restore may share the code path.
- **Shots:** 17-drawer.png → 18-after-reload.png

### BB-30: app.log warnings
- **Actual:** "a signal was written in an effect" at Shell.tsx:229, PaneView.tsx:219 and
  Composer.tsx:394 (each re-runs the graph from inside a run), plus "unknown classes: flex-grow".

## Host observations (for the lead, not app bugs)

### BB-H1: Sessions after fresh_after_task run with bypass permissions
The team was started with `jonggrang up --ask`. After a worker's `task_done` the board starts it in a
fresh session, and that session runs with "bypass permissions on" (visible in its pane, 30-terminal.png).
The composer's mode chip correctly changes from "Auto-accept edits" to "Bypass permissions"
(14-lead-open.png). From then on, that worker's shell commands no longer ask.

### BB-H2: team_status reports a worker `idle` while it runs a command
During the 40 s command in BB-01, `jonggrang status --json` had worker-1 `status: idle`. Both e2e runs
also note the reverse: after Stop interrupts a worker, the host reports it `working` for more than 23 s.

## Not covered or not reproducible
- Machines settings: not opened or changed (protocol), and not reachable anyway (BB-09).
- Stop from the palette while a worker is busy: covered by e2e flow 8 (PASS), not repeated by hand.
- Toast "Open" navigation: my click came after the toast had timed out, so it is unverified.

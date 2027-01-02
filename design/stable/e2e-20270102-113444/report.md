# Real-host e2e run 20270102-113444

**15/15 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.54.0 (feaa00c6fe870f4584ba3a13b2bce225dc63322c, candi 0.9.5) |
| App | frozen copy of 6675a3c (/home/ibnu/.cache/jg-e2e/frozen/app) |
| Project | `jge2e-270102-113444-1958` (throwaway, /tmp/jge2e-270102-113444-1958) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :155 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 91.2s | opened jge2e-270102-113444-1958 from First run (lastOpened saved; host login row: claude logged_in=True · credential file, see 02-first-run.png); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 2 | send the goal to the lead from the Board | PASS | 6.7s | the goal reached the lead's transcript | [05-goal-typed.png](05-goal-typed.png) |
| 3 | tasks appear in Kanban and List | PASS | 11.4s | task hello (queued) on the board; Kanban 06-kanban.png, List 07-list.png | [07-list.png](07-list.png) |
| 4 | open a worker, the Conversation updates live | PASS | 8.5s | 5 new transcript events appeared and the Conversation redrew (08-worker-conversation.png → 09-worker-conversation-live.png) | [09-worker-conversation-live.png](09-worker-conversation-live.png) |
| 5 | approve a permission prompt from the card | PASS | 15.0s | prompt (permission) answered with Allow once from the card, click 1 (10-approval-card.png) | [11-approval-answered.png](11-approval-answered.png) |
| 6 | reply to a plain question (sent at once) | PASS | 3.5s | delivered 2.3s after Return (not queued); the worker answered PONG | [12-reply.png](12-reply.png) |
| 7 | queue a message while busy, delivered | PASS | 33.7s | queued while busy (13-queued.png), delivered when the worker was free and answered | [14-queued-delivered.png](14-queued-delivered.png) |
| 8 | Stop interrupts | PASS | 12.5s | Stop worker-1 from the palette: composer showed gone 0.3s after Return (17-stopping.png); interrupted 0.5s after Return; Stop button gone 0.0s after the interrupt; idle 2.5s after Return (15-stop-before.png, 16-palette-stop.png) | [18-stopped.png](18-stopped.png) |
| 9 | open the task drawer, the diff shows | PASS | 6.9s | drawer of hello open; Changes shows the diff's added line | [19-drawer-changes.png](19-drawer-changes.png) |
| 10 | approve a review | PASS | 2.9s | hello approved from the drawer: done on the host | [20-approved.png](20-approved.png) |
| 11 | switch project and back | PASS | 10.8s | switched to jonggrang-desktop (21-other-project.png) and back (lastOpened follows) | [22-switched-back.png](22-switched-back.png) |
| 12 | Inbox counts match the board | PASS | 4.5s | 0 needs-you card(s) = 0 on the host; sidebar badge hidden | [23-inbox.png](23-inbox.png) |
| 13 | palette opens and filters instantly | PASS | 2.4s | opened in 287 ms, filtered in 234 ms (screen polling, ~60 ms resolution) | [25-palette-filtered.png](25-palette-filtered.png) |
| 15 | open a shell (named on 0.54), type echo hi, resize, close | PASS | 26.1s | jge2e-270102-113444-1958/w1:p6 named 'shell 1' in pane_list: `echo hi` printed hi (26-shell-echo-hi.png); stty size (36, 119) -> (30, 97) at 1100x680 (27-shell-resized.png) -> (36, 119) back at 1280x800; closed from the sidebar (28-shell-close-dialog.png) | [29-f15.png](29-f15.png) |
| 14 | quit and relaunch, state is kept (opens straight in) | PASS | 8.9s | window back 8.4s after launch, straight into jge2e-270102-113444-1958 (no First run) | [30-relaunched.png](30-relaunched.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-113444-1958` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-113444-1958`)

# Real-host e2e run 20270102-023447

**14/15 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.53.0 (d3a4053ead963327daa64d8f5c5a540b7d5705d1, candi 0.9.5) |
| App | 4ea0716 (14 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270102-023447-7316` (throwaway, /tmp/jge2e-270102-023447-7316) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :229 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 17.0s | opened jge2e-270102-023447-7316 from First run (lastOpened saved); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 2 | send the goal to the lead from the Board | PASS | 8.7s | the goal reached the lead's transcript | [05-goal-typed.png](05-goal-typed.png) |
| 3 | tasks appear in Kanban and List | PASS | 14.4s | task hello (queued) on the board; Kanban 06-kanban.png, List 07-list.png | [07-list.png](07-list.png) |
| 4 | open a worker, the Conversation updates live | PASS | 8.5s | 4 new transcript events appeared and the Conversation redrew (08-worker-conversation.png → 09-worker-conversation-live.png) | [09-worker-conversation-live.png](09-worker-conversation-live.png) |
| 5 | approve a permission prompt from the card | PASS | 17.0s | prompt (permission) answered with Allow once from the card, click 1 (10-approval-card.png) | [11-approval-answered.png](11-approval-answered.png) |
| 6 | reply to a plain question (sent at once) | PASS | 3.5s | delivered 2.3s after Return (not queued); the worker answered PONG | [12-reply.png](12-reply.png) |
| 7 | queue a message while busy, delivered | PASS | 32.7s | queued while busy (13-queued.png), delivered when the worker was free and answered | [14-queued-delivered.png](14-queued-delivered.png) |
| 8 | Stop interrupts | PASS | 10.5s | Stop worker-1 from the palette: composer showed gone 0.3s after Return (17-stopping.png); interrupted 0.5s after Return; Stop button gone 0.1s after the interrupt; idle 0.5s after Return (15-stop-before.png, 16-palette-stop.png) | [18-stopped.png](18-stopped.png) |
| 9 | open the task drawer, the diff shows | PASS | 6.8s | drawer of hello open; Changes shows the diff's added line | [19-drawer-changes.png](19-drawer-changes.png) |
| 10 | approve a review | PASS | 2.9s | hello approved from the drawer: done on the host | [20-approved.png](20-approved.png) |
| 11 | switch project and back | PASS | 10.9s | switched to jonggrang-desktop (21-other-project.png) and back (lastOpened follows) | [22-switched-back.png](22-switched-back.png) |
| 12 | Inbox counts match the board | PASS | 4.5s | 0 needs-you card(s) = 0 on the host; sidebar badge hidden | [23-inbox.png](23-inbox.png) |
| 13 | palette opens and filters instantly | PASS | 2.4s | opened in 287 ms, filtered in 235 ms (screen polling, ~60 ms resolution) | [25-palette-filtered.png](25-palette-filtered.png) |
| 15 | open a shell, type echo hi, resize, close (0.53 host) | **FAIL** | 22.1s | no selected shell row in the sidebar to close it from | [28-f15-fail.png](28-f15-fail.png) |
| 14 | quit and relaunch, state is kept (opens straight in) | PASS | 7.8s | window back 7.3s after launch, straight into jge2e-270102-023447-7316 (no First run) | [29-relaunched.png](29-relaunched.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-023447-7316` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-023447-7316`)

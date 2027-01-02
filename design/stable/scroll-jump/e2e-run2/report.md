# Real-host e2e run 20270102-092339

**8/8 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.53.1 (57441e242a1486eec602bdcd9eebdd11988aeb23, candi 0.9.5) |
| App | 3d56173 (4 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270102-092339-18820` (throwaway, /tmp/jge2e-270102-092339-18820) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :170 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 16.9s | opened jge2e-270102-092339-18820 from First run (lastOpened saved); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 2 | send the goal to the lead from the Board | PASS | 8.7s | the goal reached the lead's transcript | [05-goal-typed.png](05-goal-typed.png) |
| 3 | tasks appear in Kanban and List | PASS | 11.4s | task hello (queued) on the board; Kanban 06-kanban.png, List 07-list.png | [07-list.png](07-list.png) |
| 4 | open a worker, the Conversation updates live | PASS | 8.5s | 5 new transcript events appeared and the Conversation redrew (08-worker-conversation.png → 09-worker-conversation-live.png) | [09-worker-conversation-live.png](09-worker-conversation-live.png) |
| 6 | reply to a plain question (sent at once) | PASS | 3.5s | delivered 2.3s after Return (not queued); the worker answered PONG | [10-reply.png](10-reply.png) |
| 7 | queue a message while busy, delivered | PASS | 31.7s | queued while busy (11-queued.png), delivered when the worker was free and answered | [12-queued-delivered.png](12-queued-delivered.png) |
| 8 | Stop interrupts | PASS | 10.5s | Stop worker-1 from the palette: composer showed gone 0.3s after Return (15-stopping.png); interrupted 0.5s after Return; Stop button gone 0.0s after the interrupt; idle 0.5s after Return (13-stop-before.png, 14-palette-stop.png) | [16-stopped.png](16-stopped.png) |
| 9 | open the task drawer, the diff shows | PASS | 6.8s | drawer of hello open; Changes shows the diff's added line | [17-drawer-changes.png](17-drawer-changes.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-092339-18820` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-092339-18820`)

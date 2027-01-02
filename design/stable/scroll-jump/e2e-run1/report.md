# Real-host e2e run 20270102-092011

**6/6 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.53.1 (57441e242a1486eec602bdcd9eebdd11988aeb23, candi 0.9.5) |
| App | 3d56173 (4 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270102-092011-25298` (throwaway, /tmp/jge2e-270102-092011-25298) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :188 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 17.0s | opened jge2e-270102-092011-25298 from First run (lastOpened saved); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 2 | send the goal to the lead from the Board | PASS | 6.7s | the goal reached the lead's transcript | [05-goal-typed.png](05-goal-typed.png) |
| 4 | open a worker, the Conversation updates live | PASS | 8.5s | 4 new transcript events appeared and the Conversation redrew (06-worker-conversation.png → 07-worker-conversation-live.png) | [07-worker-conversation-live.png](07-worker-conversation-live.png) |
| 6 | reply to a plain question (sent at once) | PASS | 8.0s | delivered 3.8s after Return (not queued); the worker answered PONG | [08-reply.png](08-reply.png) |
| 7 | queue a message while busy, delivered | PASS | 38.4s | queued while busy (09-queued.png), delivered when the worker was free and answered | [10-queued-delivered.png](10-queued-delivered.png) |
| 8 | Stop interrupts | PASS | 11.5s | Stop worker-1 from the palette: composer showed gone 0.3s after Return (13-stopping.png); interrupted 0.5s after Return; Stop button gone 0.0s after the interrupt; idle 1.5s after Return (11-stop-before.png, 12-palette-stop.png) | [14-stopped.png](14-stopped.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-092011-25298` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-092011-25298`)

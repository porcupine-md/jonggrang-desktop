# Real-host e2e run 20270101-200813

**14/14 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.51.0 (8a6e85a16d2fcb5bc49c1e44e452bf4ca87b99f8, candi 0.9.5) |
| App | b78d64b (0 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270101-200813-7396` (throwaway, /tmp/claude-1001/s/619448363175/scratchpad/jge2e-270101-200813-7396) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :198 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 7.8s | opened jge2e-270101-200813-7396 from First run (lastOpened saved); trusted lead, worker-1 from the banner | [03-board.png](03-board.png) |
| 2 | send the goal to the lead from the Board | PASS | 8.7s | the goal reached the lead's transcript | [04-goal-typed.png](04-goal-typed.png) |
| 3 | tasks appear in Kanban and List | PASS | 11.4s | task hello (queued) on the board; Kanban 05-kanban.png, List 06-list.png | [06-list.png](06-list.png) |
| 4 | open a worker, the Conversation updates live | PASS | 8.5s | 4 new transcript events appeared and the Conversation redrew (07-worker-conversation.png → 08-worker-conversation-live.png) | [08-worker-conversation-live.png](08-worker-conversation-live.png) |
| 5 | approve a permission prompt from the card | PASS | 21.6s | prompt (?) answered with Allow once from the card (09-approval-card.png) | [10-approval-answered.png](10-approval-answered.png) |
| 6 | reply to a plain question (sent at once) | PASS | 3.5s | delivered 2.3s after Return (not queued); the worker answered PONG | [11-reply.png](11-reply.png) |
| 7 | queue a message while busy, delivered | PASS | 32.7s | queued while busy (12-queued.png), delivered when the worker was free and answered | [13-queued-delivered.png](13-queued-delivered.png) |
| 8 | Stop interrupts | PASS | 30.9s | Stop worker-1 from the palette: interrupted 3.1s after Return, but the host still reports `working` 23s later (14-palette-stop.png) | [15-stopped.png](15-stopped.png) |
| 9 | open the task drawer, the diff shows | PASS | 6.9s | drawer of hello open; Changes shows the diff's added line | [16-drawer-changes.png](16-drawer-changes.png) |
| 10 | approve a review | PASS | 2.9s | hello approved from the drawer: done on the host | [17-approved.png](17-approved.png) |
| 11 | switch project and back | PASS | 18.1s | switched to jonggrang-desktop (18-other-project.png) and back (lastOpened follows) | [19-switched-back.png](19-switched-back.png) |
| 12 | Inbox counts match the board | PASS | 4.5s | 0 needs-you card(s) = 0 on the host; sidebar badge hidden | [20-inbox.png](20-inbox.png) |
| 13 | palette opens and filters instantly | PASS | 2.4s | opened in 285 ms, filtered in 234 ms (screen polling, ~60 ms resolution) | [22-palette-filtered.png](22-palette-filtered.png) |
| 14 | quit and relaunch, state is kept (opens straight in) | PASS | 7.8s | window back 7.3s after launch, straight into jge2e-270101-200813-7396 (no First run) | [23-relaunched.png](23-relaunched.png) |

## Notes

- After Stop interrupted worker-1, the host kept reporting it `working` (the app shows Working and a Stop button).

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop restored, sha256 verified (2 files)
- candi session `jge2e-270101-200813-7396` is left for the lead to stop (`jonggrang runtime session stop jge2e-270101-200813-7396`)

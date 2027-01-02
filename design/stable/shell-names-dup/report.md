# Real-host e2e run 20270102-123020

**2/2 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.54.0 (feaa00c6fe870f4584ba3a13b2bce225dc63322c, candi 0.9.5) |
| App | e2f6466 (4 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270102-123020-8360` (throwaway, /tmp/jge2e-270102-123020-8360) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :218 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 17.4s | opened jge2e-270102-123020-8360 from First run (lastOpened saved; host login row: claude logged_in=True · credential file, see 02-first-run.png); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 15 | open a shell (named on 0.54), type echo hi, resize, close | PASS | 30.6s | jge2e-270102-123020-8360/w1:p4 named 'shell 1' in pane_list: `echo hi` printed hi (05-shell-echo-hi.png); stty size (36, 119) -> (30, 97) at 1100x680 (06-shell-resized.png) -> (36, 119) back at 1280x800; a second shell jge2e-270102-123020-8360/w1:p5 (pane_list names ['shell 1', 'shell 2']; sidebar 07-shell-two-rows.png); jge2e-270102-123020-8360/w1:p5 closed from the sidebar (08-shell-close-dialog.png) | [09-f15.png](09-f15.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-123020-8360` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-123020-8360`)

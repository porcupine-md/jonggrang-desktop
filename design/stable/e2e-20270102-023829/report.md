# Real-host e2e run 20270102-023829

**2/2 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.53.0 (d3a4053ead963327daa64d8f5c5a540b7d5705d1, candi 0.9.5) |
| App | 4ea0716 (14 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270102-023829-21387` (throwaway, /tmp/jge2e-270102-023829-21387) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :247 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | PASS | 16.9s | opened jge2e-270102-023829-21387 from First run (lastOpened saved); trusted lead, worker-1 from the banner | [04-board.png](04-board.png) |
| 15 | open a shell, type echo hi, resize, close (0.53 host) | PASS | 26.1s | jge2e-270102-023829-21387/w1:p4: `echo hi` printed hi (05-shell-echo-hi.png); stty size (36, 119) -> (30, 97) at 1100x680 (06-shell-resized.png) -> (36, 119) back at 1280x800; closed from the sidebar (07-shell-close-dialog.png) | [08-f15.png](08-f15.png) |

## Notes

- none

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-023829-21387` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-023829-21387`)

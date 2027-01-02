# Real-host e2e run 20270101-204946

**0/1 flows passed.**

| Item | Value |
|---|---|
| Host | jonggrang 0.52.0 (b312b4fb25564b169a1fbf52aee216346fd92fb2, candi 0.9.5) |
| App | f4ce49d (9 uncommitted file(s) under app/ in the checkout) |
| Project | `jge2e-270101-204946-6164` (throwaway, /tmp/jge2e-270101-204946-6164) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :235 1440x900, app window 1280x800 |

## Flows

| # | Flow | Result | Time | Check | Shot |
|---|---|---|---|---|---|
| 1 | connect + open project | **FAIL** | 34.6s | timed out after 30s waiting for lastOpened = jge2e-270101-204946-6164 | [02-f1-fail.png](02-f1-fail.png) |

## Notes

- Flow 1 failed, so the other flows were skipped.

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop restored, sha256 verified (2 files)
- candi session `jge2e-270101-204946-6164` is left for the lead to stop (`jonggrang runtime session stop jge2e-270101-204946-6164`)

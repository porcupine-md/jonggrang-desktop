# Robustness run 20270101-224609

**0 FAIL, 0 WARN, 7 PASS** (3 INFO).

| Item | Value |
|---|---|
| Host | jonggrang 0.52.0 (b312b4fb25564b169a1fbf52aee216346fd92fb2, candi 0.9.5) |
| App | frozen copy of 45abfb0 (/home/ibnu/.cache/jg-e2e/frozen/app) |
| Project | `jgrob-270101-224609-15154` (throwaway, /tmp/claude-1001/s/018163147583/scratchpad/jgrob-270101-224609-15154) |
| Team | lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane |
| Screen | Xvfb :243 1440x900, app window 1280x800 |

## Checks

| Check | Result | Detail |
|---|---|---|
| flow 1: connect + open project | PASS | opened jgrob-270101-224609-15154 from First run (lastOpened saved); trusted lead, worker-1 from the banner (114s) |
| first open: no connection toast | PASS | toasts since launch: none |
| recovery: operator child KILLed | PASS | 1 operator child(ren) sent SIGKILL; conn connecting → online; online again after 0.3 s (limit 5 s); toasts none; 1 operator child(ren) now; shots 05-kill-9-during.png, 06-kill-9-after.png (9s) |
| recovery: operator child TERMed (upgrade restart) | PASS | 1 operator child(ren) sent SIGTERM; conn connecting → online; online again after 0.3 s (limit 5 s); toasts none; 1 operator child(ren) now; shots 07-kill-15-during.png, 08-kill-15-after.png (9s) |
| recovery: team stopped and started | PASS | down then up; trust prompts none answered from the app banner; conn no change; toasts none; shots 09-team-down.png, 10-team-back.png (121s) |
| recovery: sleep/wake (SIGSTOP 60 s) | PASS | SIGSTOP app 4065680 for 60 s, then SIGCONT; conn stayed online (limit 5 s); window there; toasts none; shots 11-wake-3s.png, 12-wake-30s.png (90s) |
| soak: RSS growth | INFO | busy (3 prompt rounds to worker-1 and the lead, 0 worker restarts), 5 min. App RSS 334.3 → 343.0 MB; first-2-min mean 334.3 MB, last-2-min mean 340.8 MB (+6.5 MB); slope after a 1-min warm-up +2205 kB/min = +38.2 %/h over 4 min (FAIL > 20 %/h, WARN > 2 %/h). Operator child 37.1 → 37.2 MB. Too short to judge (needs 15 min after the warm-up) |
| soak: JS cache entry counts | PASS | flat after the warm-up (26 counts) |
| soak: calls/s and JS lag | INFO | calls/s mean 1.07 (first 1.32, last 0.97, max 1.32); JS lag max 7 ms, p95 max 0 ms |
| app log: no toasts, console errors or unhandled rejections | PASS | toasts 0, console error lines 0 |
| app log: background errors (quiet, no toast) | INFO | 6× JSON-RPC error -32602: candi is not running: start it with `jonggrang up` or `jonggrang runtime --session <name> server` (socket <sock>: No such file or directo; 2× connection closed: [exited] the operator server of the local jonggrang ended (killed); 1× [failed] events_history: candi is not running: start it with `jonggrang up` or `jonggrang runtime --session <name> server` (socket <sock>: No such file or direc; 1× workspace_list: candi is not running: start it with `jonggrang up` or `jonggrang runtime --session <name> server` (socket <sock>: No such file or directory (os ; 1× [project_ambiguous] agent_prompt_list: pass project: more than one project (or none) is in scope; 1× workspace_list: candi workspace.list: server_unavailable: server is shutting down; 1× tab_list: candi workspace.list: server_unavailable: server is shutting down |

Samples: [samples.csv](samples.csv) (one a minute), [soak.json](soak.json) (samples + every diag line).

## Console error lines (not [jg-diag])

```
none
```

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop restored, sha256 verified (2 files)
- candi session `jgrob-270101-224609-15154` is left for the lead to stop (`jonggrang runtime session stop jgrob-270101-224609-15154`)

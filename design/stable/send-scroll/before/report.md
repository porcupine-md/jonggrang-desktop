# send-scroll real-host run 20270102-134533

- Host: jonggrang 0.54.0 (feaa00c6fe870f4584ba3a13b2bce225dc63322c, candi 0.9.5)
- App: frozen copy of 42457f2 (/home/ibnu/.cache/jg-e2e/frozen/app)
- Project: `jge2e-270102-134533-1656` (throwaway, /tmp/jge2e-270102-134533-1656)
- Team: lead claude:haiku, workers claude:haiku,pi (`up --ask`), reviewer registered with no pane
- Screen: Xvfb :165 1440x900, app window 1280x800

## Flows

- 1 connect + open project: PASS opened jge2e-270102-134533-1656 from First run (lastOpened saved; host login row: claude logged_in=True · credential file, see 02-first-run.png); trusted lead, worker-1 from the banner
- 2 worker-1 (claude): five sends: PASS worker-1 (claude): 5 sends
- 3 worker-2 (pi): five sends: PASS worker-2 (pi): 5 sends

## Sends

| Agent | Send | At end before | Scroll events | Frames (fps) | Jumps | Flash frames |
|---|---|---|---|---|---|---|
| worker-1 | 1 | yes | 6 | 129 (17.2) | none | none |
| worker-1 | 2 | yes | 8 | 129 (17.2) | none | none |
| worker-1 | 3 | yes | 6 | 128 (17.1) | none | none |
| worker-1 | 4 | yes | 6 | 128 (17.1) | none | none |
| worker-1 | 5 | yes | 6 | 128 (17.0) | none | none |
| worker-2 | 1 | yes | 8 | 128 (17.1) | none | none |
| worker-2 | 2 | yes | 6 | 128 (17.1) | none | none |
| worker-2 | 3 | yes | 6 | 127 (17.0) | none | none |
| worker-2 | 4 | yes | 7 | 128 (17.1) | t+932 ms: 70 pt above the end (y=63, h=777) | none |
| worker-2 | 5 | yes | 7 | 128 (17.1) | t+623 ms: 70 pt above the end (y=166, h=880) | none |

**Result: 2 of 10 sends jumped.**

trace.csv: every scroll event (gap_to_end > 0: the viewport's bottom is above the content's end). frames.csv: each captured frame's mean difference from the one before; flash-*.png: a frame unlike both neighbours.

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-134533-1656` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-134533-1656`)

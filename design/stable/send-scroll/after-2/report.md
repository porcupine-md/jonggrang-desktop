# send-scroll real-host run 20270102-140636

- Host: jonggrang 0.54.0 (feaa00c6fe870f4584ba3a13b2bce225dc63322c, candi 0.9.5)
- App: 42457f2 (6 uncommitted file(s) under app/ in the checkout)
- Project: `jge2e-270102-140636-457` (throwaway, /tmp/jge2e-270102-140636-457)
- Team: lead claude:haiku, workers claude:haiku,pi (`up --ask`), reviewer registered with no pane
- Screen: Xvfb :196 1440x900, app window 1280x800

## Flows

- 1 connect + open project: PASS opened jge2e-270102-140636-457 from First run (lastOpened saved; host login row: claude logged_in=True · credential file, see 02-first-run.png); trusted lead, worker-1 from the banner
- 2 worker-1 (claude): 6 sends: PASS worker-1 (claude): 6 sends
- 3 worker-2 (pi): 6 sends: PASS worker-2 (pi): 6 sends

## Sends

| Agent | Send | At end before | Scroll events | Frames (fps) | Jumps | Flash frames |
|---|---|---|---|---|---|---|
| worker-1 | 1 | yes | 4 | 373 (17.1) | none | none |
| worker-1 | 2 | yes | 4 | 128 (17.0) | none | none |
| worker-1 | 3 | yes | 4 | 357 (16.2) | none | none |
| worker-1 | 4 | yes | 4 | 129 (17.2) | none | none |
| worker-1 | 5 | yes | 4 | 369 (16.9) | none | none |
| worker-1 | 6 | yes | 4 | 120 (16.0) | none | none |
| worker-2 | 1 | yes | 3 | 373 (17.1) | none | none |
| worker-2 | 2 | yes | 4 | 119 (15.7) | none | none |
| worker-2 | 3 | yes | 4 | 340 (15.3) | none | none |
| worker-2 | 4 | yes | 4 | 128 (17.1) | none | none |
| worker-2 | 5 | yes | 4 | 372 (17.1) | none | none |
| worker-2 | 6 | yes | 4 | 128 (17.2) | none | none |

**Result: 0 of 12 sends jumped.**

trace.csv: every scroll event (gap_to_end > 0: the viewport's bottom is above the content's end). frames.csv: each captured frame's mean difference from the one before; flash-*.png: a frame unlike both neighbours.

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-140636-457` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-140636-457`)

# send-scroll real-host run 20270102-135956

- Host: jonggrang 0.54.0 (feaa00c6fe870f4584ba3a13b2bce225dc63322c, candi 0.9.5)
- App: 42457f2 (6 uncommitted file(s) under app/ in the checkout)
- Project: `jge2e-270102-135956-8447` (throwaway, /tmp/jge2e-270102-135956-8447)
- Team: lead claude:haiku, workers claude:haiku,pi (`up --ask`), reviewer registered with no pane
- Screen: Xvfb :216 1440x900, app window 1280x800

## Flows

- 1 connect + open project: PASS opened jge2e-270102-135956-8447 from First run (lastOpened saved; host login row: claude logged_in=True · credential file, see 02-first-run.png); trusted lead, worker-1 from the banner
- 2 worker-1 (claude): 6 sends: PASS worker-1 (claude): 6 sends
- 3 worker-2 (pi): 6 sends: PASS worker-2 (pi): 6 sends

## Sends

| Agent | Send | At end before | Scroll events | Frames (fps) | Jumps | Flash frames |
|---|---|---|---|---|---|---|
| worker-1 | 1 | yes | 12 | 377 (17.4) | none | none |
| worker-1 | 2 | yes | 6 | 130 (17.2) | t+605 ms: 70 pt above the end (y=286, h=1000) | none |
| worker-1 | 3 | yes | 9 | 379 (17.4) | t+604 ms: 90 pt above the end (y=389, h=1123) | none |
| worker-1 | 4 | yes | 7 | 129 (17.1) | t+608 ms: 70 pt above the end (y=1112, h=1826) | none |
| worker-1 | 5 | yes | 10 | 379 (17.4) | t+712 ms: 90 pt above the end (y=1215, h=1949) | none |
| worker-1 | 6 | yes | 6 | 130 (17.3) | t+616 ms: 70 pt above the end (y=1938, h=2652) | none |
| worker-2 | 1 | yes | 11 | 376 (17.3) | t+3938 ms: 445 pt above the end (y=0, h=1089) | none |
| worker-2 | 2 | yes | 9 | 127 (17.0) | t+606 ms: 70 pt above the end (y=445, h=1159) | none |
| worker-2 | 3 | yes | 10 | 376 (17.3) | t+715 ms: 90 pt above the end (y=548, h=1282); t+2990 ms: 633 pt above the end (y=638, h=1915) | none |
| worker-2 | 4 | yes | 9 | 128 (17.1) | t+712 ms: 70 pt above the end (y=1271, h=1985) | none |
| worker-2 | 5 | yes | 8 | 377 (17.3) | t+6381 ms: 633 pt above the end (y=1464, h=2741) | none |
| worker-2 | 6 | yes | 8 | 130 (17.2) | t+623 ms: 70 pt above the end (y=2097, h=2811) | none |

**Result: 11 of 12 sends jumped.**

trace.csv: every scroll event (gap_to_end > 0: the viewport's bottom is above the content's end). frames.csv: each captured frame's mean difference from the one before; flash-*.png: a frame unlike both neighbours.

## Teardown

- team stopped (jonggrang down)
- project record forgotten
- ~/.config/jonggrang-desktop: 2 unchanged, 0 restored, 0 left as is
- candi session `jge2e-270102-135956-8447` is left for the lead to stop (`jonggrang runtime session stop jge2e-270102-135956-8447`)

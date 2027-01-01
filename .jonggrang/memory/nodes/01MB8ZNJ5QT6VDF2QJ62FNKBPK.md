---
id: 01MB8ZNJ5QT6VDF2QJ62FNKBPK
kind: fact
title: 'e2e.py stop_button(): the composer Stop is found by pixels in region (730,745,170x28)'
about:
- scripts/e2e-real/e2e.py
links: []
supersedes: []
by:
  agent: a35
  task: stable-soak-harness
  branch: main
created: 2027-01-01T16:00:03Z
---

Stop shows a 10x10 outlined square icon plus an esc chip (#252629, about 14 rows). While it reads Stopping… the chip is hidden, and when Stop is gone there is no icon. Checked against the old shots: 12-queued gives stop, 11-reply gives gone. Dark theme, 1280x800 window.

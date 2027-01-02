---
id: 01MB8J7PQ1DJRMF5VNTQY9XZ8S
kind: gotcha
title: pane_close on a shell pane needs a candi confirm; with nobody attached it refuses confirm_nobody
about:
- app/src/store/store.ts
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a40
  task: t5
  branch: main
created: 2027-01-01T12:05:17Z
---

store.paneClose drops the pane only after the call resolves; ConfirmDialog shows errorText ('Nobody on the host to confirm'). Test it via mock.failures.paneClose = "[confirm_nobody] ..." (overlays.entry has a btn-refuse-close toggle).

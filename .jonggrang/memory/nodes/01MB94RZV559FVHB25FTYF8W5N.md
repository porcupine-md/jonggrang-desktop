---
id: 01MB94RZV559FVHB25FTYF8W5N
kind: convention
title: scripts/e2e-real/run.sh holds a global flock; new long-lived children must close fd 9
about:
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a35
  task: e2e-lock
  branch: main
created: 2027-01-01T17:29:18Z
---

fd 9 holds $XDG_RUNTIME_DIR/jonggrang-e2e.lock until run.sh exits (after teardown). Any child that can outlive the run (Xvfb, nsh run, jonggrang up/down/agent, the python drivers) is started with `9>&-`; add that to any new one, or a leftover process keeps the lock forever. A second run exits 3; --wait queues. Don't edit run.sh while a run is going: bash reads the script as it executes.

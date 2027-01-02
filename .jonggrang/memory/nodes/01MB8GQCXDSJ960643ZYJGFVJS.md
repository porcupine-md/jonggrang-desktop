---
id: 01MB8GQCXDSJ960643ZYJGFVJS
kind: gotcha
title: Ctrl+K palette freezes the JS thread 3–8 s while open on a ~90-task board
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a35
  task: perf-profile
  branch: main
created: 2027-01-01T11:38:54Z
---

GoToAnything all()/shown() are plain functions re-run on every store change (views recompute ~9/s). Measured with a 50 ms lag timer. Fix: computed + snapshot + row cap + keyed Each. See design/v6-PERF.md C1.

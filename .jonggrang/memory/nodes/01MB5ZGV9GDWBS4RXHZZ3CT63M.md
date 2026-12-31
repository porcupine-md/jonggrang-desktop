---
id: 01MB5ZGV9GDWBS4RXHZZ3CT63M
kind: gotcha
title: NSH warns when an effect writes a signal it (or its graph) reads; defer the write with queueMicrotask
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a6
  task: screen-inbox-v2
  branch: main
created: 2026-12-31T11:59:45Z
---

'a signal was written in an effect' re-runs the graph. Keep a plain mirror for synchronous logic and set the signal in queueMicrotask (see inbox/model.ts observeStatuses).

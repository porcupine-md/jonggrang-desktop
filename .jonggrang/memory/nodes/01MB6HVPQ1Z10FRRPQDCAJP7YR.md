---
id: 01MB6HVPQ1Z10FRRPQDCAJP7YR
kind: gotcha
title: Activity parseTime reads numbers < 1e12 as seconds; use msTime for at_ms
about:
- app/src/screens/activity/**
links: []
supersedes: []
by:
  agent: a16
  task: status-from-host
  branch: main
created: 2026-12-31T17:20:15Z
---

host.* and pane.* events carry at_ms (epoch ms). activity/model.ts msTime() takes numbers as ms.

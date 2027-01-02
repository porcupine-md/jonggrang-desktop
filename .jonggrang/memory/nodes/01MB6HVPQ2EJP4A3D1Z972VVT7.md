---
id: 01MB6HVPQ2EJP4A3D1Z972VVT7
kind: fact
title: Activity coalesces noisy pane events by FeedItem.group within COALESCE_MS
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

pane.output/title/cwd and working-progress updates get group keys; coalesce() merges into the latest row of the group (count, ' ×N'), and grouped items don't bump unseen. The Panes chip is off by default (DEFAULT_KINDS).

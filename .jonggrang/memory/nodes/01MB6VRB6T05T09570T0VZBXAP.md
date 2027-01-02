---
id: 01MB6VRB6T05T09570T0VZBXAP
kind: decision
title: 'Files v3: changed files are grouped by the lease glob that covers them, not by task-touched data'
about:
- app/src/screens/files/**
links: []
supersedes: []
by:
  agent: a22
  task: v3-files
  branch: main
created: 2026-12-31T20:13:11Z
---

groupChanges() in screens/files/model.ts matches each path against board.leases (globMatch, first lease wins) and uses that lease's task/holder. Files outside every lease end up in a 'Not leased' group with the key 'unleased'. Committed tasks come from `report` (toTaskCommits), and their state comes from report.status or else board task status via TASK_STATUS labels.

---
id: 01MB88FKKW14F1CS30KJ0JYZYB
kind: fact
title: Task claim time / commit come from store.taskMeta(id) (events_history via Remote::task_ledger)
about:
- app/src/store/**
- app/src/screens/board/**
- app/src/screens/drawer/**
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a38
  task: c6-sidebar-data
  branch: main
created: 2027-01-01T09:14:50Z
---

team_status/task_get lack them (API_GAPS 40). store.taskMeta(id) → {claimedAt, claimedBy, doneAt, commit, files}, ms or null. Seeded once per project plus every snapshot, then kept live from task.claimed/done/approval events. files only after store.loadTaskFiles(id), which counts the `diff {task}` headers. The task.done data.commit is the short hash.

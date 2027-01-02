---
id: 01MB88REVCQCS55HHAGJG4W8YB
kind: convention
title: 'Rail times come from store.taskMeta (task_ledger): claimedAt = Since, doneAt = CheckStrip ''last run'''
about:
- app/src/screens/agent/Rail.tsx
- app/src/screens/panes/workspace.entry.tsx
- app/src/screens/panes/*.test.tsx
links: []
supersedes: []
by:
  agent: a34
  task: t4
  branch: main
created: 2027-01-01T09:19:40Z
---

Both hide when unknown (no events_history). In tests, seed with store.taskLedger.set(...) (workspace.entry.tsx hook-ledger) AFTER any mock setTaskStatus: the mock's ledger event has no `at`, so noteTaskEvent overwrites done_at with null.

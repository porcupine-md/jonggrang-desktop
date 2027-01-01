---
id: 01MB8B9TMDZ3GAEHJ7S6TYCQFY
kind: convention
title: 'Background failures use store background(), not fail(): quiet Machines line, never a toast'
about:
- app/src/store/store.ts
- app/src/shell/Toasts.tsx
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a34
  task: v5-fix-board-toasts
  branch: main
created: 2027-01-01T10:04:07Z
---

store.ts fail() sets lastError (error toast) and is for user actions only. Polling, snapshots, auto session follow and quiet reads call background(e), which sets store.backgroundError {text, at, count}. MachinesScreen shows it as a line. project_ambiguous always goes to background.

---
id: 01MB8SNQ7MJQFYXN94V9QMY7E3
kind: decision
title: Board default status filter is fixed once per project after statusLoaded (BB-18)
about:
- app/src/screens/board/Kanban.tsx
links: []
supersedes: []
by:
  agent: a35
  task: bb-board
  branch: main
created: 2027-01-01T14:15:16Z
---

Kanban keeps autoStatus {project,status}: effectiveStatus(null, tasks) read once after store.statusLoaded(). Later tasks never flip All to Ongoing; the user's pick (settings boardStatus) always wins.

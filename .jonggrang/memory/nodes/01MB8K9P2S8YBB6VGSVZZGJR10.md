---
id: 01MB8K9P2S8YBB6VGSVZZGJR10
kind: convention
title: Board lists cap at kanbanModel.PAGE (30) with 'Show N more'; page after heldList
about:
- app/src/screens/board/**
links: []
supersedes: []
by:
  agent: a41
  task: perf-board
  branch: main
created: 2027-01-01T12:23:51Z
---

Kanban columns and TaskList slice the heldList output with pageOf(held(), showAll) so F5 hold-in-place still sees the full list. testIDs: board-col-<col>-more, board-list-more (label 'Show N more' / 'Show fewer'). board.long.entry.tsx is a 91-queued-task fixture for perf/paging tests.

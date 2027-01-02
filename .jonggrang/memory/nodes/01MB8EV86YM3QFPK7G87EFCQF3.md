---
id: 01MB8EV86YM3QFPK7G87EFCQF3
kind: convention
title: Board status filter is per project in Storage key jonggrang.boardStatus; unset = Ongoing if work in flight, else All
about:
- app/src/screens/board/**
- app/src/settings/**
links: []
supersedes: []
by:
  agent: a39
  task: board-list-simple
  branch: main
created: 2027-01-01T11:06:03Z
---

settings boardStatusFor returns null until picked; kanbanModel.effectiveStatus resolves the default. It filters the Kanban columns too (columnsFor: Ongoing hides Done). Tests needing the Done column preset storage {'jonggrang.boardStatus': '{"app":"all"}'} or press id:board-status-all.

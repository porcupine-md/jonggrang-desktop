---
id: 01MB8EV86ZRHTK5RZ9WFGA8YXP
kind: module
title: Desktop board list is flat via kanbanModel.listRowsOf; ListGroup/listGroupsOf/visibleRowIds were removed
about:
- app/src/screens/board/**
- app/src/ui/Tasks.tsx
links: []
supersedes: []
by:
  agent: a39
  task: board-list-simple
  branch: main
created: 2027-01-01T11:06:03Z
---

Row status icon is ui TaskStatusIcon (testID board-row-<id>-mark, glyph in -mark-glyph, label = state name). Empty list line is board-list-empty (board-list-show-all on Ongoing). The v4 fixture has three needs-you rows (login-form, signup, api-auth) that sort first.

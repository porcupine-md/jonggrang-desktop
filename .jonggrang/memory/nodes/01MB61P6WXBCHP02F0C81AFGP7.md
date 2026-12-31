---
id: 01MB61P6WXBCHP02F0C81AFGP7
kind: convention
title: Mock status changes go through mock.setAgentStatus(paneOrAgent, status) / setTaskStatus
about:
- app/src/store/mock.ts
- app/src/store/mock-data/**
links: []
supersedes: []
by:
  agent: a3
  task: mock-realistic
  branch: main
created: 2026-12-31T12:37:38Z
---

They update the pane and the board entry and emit agent_status / ledger events like the host does, so the store marks hidden panes unread. appendPane keeps the last 3000 lines; paneRead(pane, lines) returns the tail.

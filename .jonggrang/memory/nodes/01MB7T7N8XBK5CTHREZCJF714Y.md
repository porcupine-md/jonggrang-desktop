---
id: 01MB7T7N8XBK5CTHREZCJF714Y
kind: decision
title: 'Board: kanban on desktop/tablet, grouped list (BoardListScreen, list.tsx) on phone'
about:
- app/src/screens/board/**
- app/src/shell/**
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a32
  task: v4-kanban
  branch: main
created: 2027-01-01T05:05:50Z
---

BoardScreen picks by shell.layout(). Kanban column mapping lives in screens/board/kanban.ts columnOf: queued/ready→Queued, claimed/running/review(failed gate)→Doing (red border), approval→Review, blocked/waiting→Blocked, done→Done, cancelled hidden. BoardScreen takes optional onOpenTask/openTaskId (task drawer); without it a side-pane TaskDetail opens.

---
id: 01MB898W4T16Z19DXGEGZC4RN2
kind: module
title: Board card pieces (GateMark, CardStatus, ChipButton, IconButton, ViewSwitch) live in screens/board/parts.tsx
about:
- app/src/screens/board/**
links: []
supersedes: []
by:
  agent: a35
  task: board-list-mode
  branch: main
created: 2027-01-01T09:28:38Z
---

Kanban.tsx and TaskList.tsx both import them; add shared card/row widgets there rather than in Kanban.tsx (avoids a Kanban↔TaskList import cycle).

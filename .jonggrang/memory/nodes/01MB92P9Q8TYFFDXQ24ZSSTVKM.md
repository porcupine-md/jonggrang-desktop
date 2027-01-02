---
id: 01MB92P9Q8TYFFDXQ24ZSSTVKM
kind: convention
title: Task steps come from store/taskSteps.ts (taskStepsOf / taskStepLabel); no per-screen check models
about:
- app/src/screens/agent/Rail.tsx
- app/src/screens/drawer/**
- app/src/screens/agent/Workspace.tsx
- app/src/store/taskSteps.ts
links: []
supersedes: []
by:
  agent: a35
  task: bb-state
  branch: main
created: 2027-01-01T16:52:53Z
---

Rail railSteps, drawer checkStrip and the header pill all map from taskStepsOf: Claimed/Working › Gate › Review › Done. Leases aren't a step (they're released on gate pass). Approval = Review running, label 'In review', never 'Done'.

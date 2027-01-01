---
id: 01MB8QEN5W8SHCE67JYC2H5NJH
kind: gotcha
title: 'Mock v4 fixture: worker-1 has a pending candi confirm, so its state stays needs-you after answering'
about:
- app/src/store/**/*.test.tsx
- app/src/store/mock.ts
links: []
supersedes: []
by:
  agent: a40
  task: t7
  branch: main
created: 2027-01-01T13:36:28Z
---

Tests checking that an answered prompt clears must assert agentView(..).needsInput === null, not state !== 'needs-you' (the confirm c1 on pane w1:p2 keeps needs-you).

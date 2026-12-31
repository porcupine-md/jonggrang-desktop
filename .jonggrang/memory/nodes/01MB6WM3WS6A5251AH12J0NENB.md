---
id: 01MB6WM3WS6A5251AH12J0NENB
kind: gotcha
title: Machines test harness bar must wrap at 390 wide
about:
- app/src/screens/machines/machines.entry.tsx
links: []
supersedes: []
by:
  agent: a17
  task: v3fix-machines
  branch: main
created: 2026-12-31T20:28:21Z
---

machines.entry.tsx's harness buttons row overflows at phone width; a view past x=390 cannot be pressed ("outside the viewport"). The row is flex-wrap now; keep it so when adding harness buttons.

---
id: 01MB88YX53ZAEN78T6X4K80JXP
kind: fact
title: 'Drawer check strip is ui CheckStrip with testID drawer-check: labels are ''<Label>: ok|running|failed|pending'''
about:
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a38
  task: c4-board-drawer
  branch: main
created: 2027-01-01T09:23:12Z
---

Drawer CheckState maps done→ok, active→running, failed→failed, todo→pending. Step ids stay drawer-check-<id>, with -icon or -spinner children. Memory files (.jonggrang/memory/) fold under drawer-memory-fold and start collapsed.

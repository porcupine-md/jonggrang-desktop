---
id: 01MB88FKKX2QWGPGKYVHJCCTJ2
kind: gotcha
title: The ledger JgEvent `at` stays typed string; events_history gives numbers
about:
- app/src/store/types.ts
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a38
  task: c6-sidebar-data
  branch: main
created: 2027-01-01T09:14:50Z
---

Widening types.ts `at` to string|number breaks screens/drawer/model.ts (Date.parse(e.at)). Use ledgerSeconds(at) from store, which accepts both.

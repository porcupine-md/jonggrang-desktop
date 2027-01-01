---
id: 01MB9CK71X2TQK4Z8Q5RZZTFGG
kind: fact
title: errors.ts knows not_running/conflict, but native error_kind() still remaps them to failed/refused
about:
- app/src/ui/errors.ts
- app/ext/jonggrang-native/src/lib.rs
- app/src/screens/files/model.ts
links: []
supersedes: []
by:
  agent: a35
  task: fix-053-leftovers
  branch: main
created: 2027-01-01T19:45:57Z
---

app/ext/jonggrang-native/src/lib.rs error_kind maps not_running→failed, conflict→refused (not in APP_KINDS), so the UI only sees the new codes after that mapping changes. files/model.ts relies on `refused` for dirty-file refusals, so it needs updating at the same time.

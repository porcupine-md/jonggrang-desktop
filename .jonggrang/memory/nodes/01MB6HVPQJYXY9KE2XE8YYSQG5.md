---
id: 01MB6HVPQJYXY9KE2XE8YYSQG5
kind: fact
title: 'Inbox host state: inboxState(store).confirms / notices fed by applyHostEvents via store.onEvents'
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a16
  task: status-from-host
  branch: main
created: 2026-12-31T17:20:15Z
---

confirm_pending adds (by id), confirm_resolved removes; a confirm on an agent's pane puts the row in needs-you. host.seen with notifications:true marks notices seen.

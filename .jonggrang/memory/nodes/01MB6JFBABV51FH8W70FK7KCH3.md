---
id: 01MB6JFBABV51FH8W70FK7KCH3
kind: decision
title: Host confirms live in the store (store.confirms), not the Inbox model
about:
- app/src/store/**
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a12
  task: confirms-seed
  branch: main
created: 2026-12-31T17:30:59Z
---

The store seeds them in refreshHost (on connect and on reset) via refreshConfirms and applies host.confirm_pending/resolved in apply(). Ids that came or went live while a seed was in flight win over the older seed. inboxState() keeps only notices; HostConfirm/PendingConfirm types are in store/types.ts.

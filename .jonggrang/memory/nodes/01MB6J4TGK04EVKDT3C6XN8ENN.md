---
id: 01MB6J4TGK04EVKDT3C6XN8ENN
kind: decision
title: Store patches the board from ledger data.delta (store/delta.ts); team_status refetch only without delta or on reset
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a16
  task: store-delta-fixes-2
  branch: main
created: 2026-12-31T17:25:14Z
---

applyDelta mirrors bridge/src/events.rs apply_delta (task null + e.task = deleted, drops its leases; leases replace the task's; agent name/status always, other fields only when non-null; pane_id -> pane) and also sets/clears agent.task from task deltas (claimed/running/waiting). Agent usage/model/harness are NOT in real deltas, so they go stale until a reset. Tests that need a re-fetch set mock.deltas = false.

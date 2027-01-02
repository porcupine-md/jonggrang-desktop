---
id: 01MB6WK3E3E5DHQZ4ST1TFZK6X
kind: gotcha
title: Inbox row ages need observeStatuses running; the shell's Toasts calls it, test entries must too
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a19
  task: v3fix-inbox
  branch: main
created: 2026-12-31T20:27:48Z
---

InboxRow.since comes from inboxState.seen, which only observeStatuses (called in shell/Toasts.tsx) writes; the first snapshot records 0 (no age). inbox.entry.tsx runs the same effect as a stand-in. Fallback is team_status last_seen via model.epochMs (Unix seconds → ms). The mock store refreshes only the agent named in backend.ledger('agent','updated',_,name): emit one per agent you mutate.

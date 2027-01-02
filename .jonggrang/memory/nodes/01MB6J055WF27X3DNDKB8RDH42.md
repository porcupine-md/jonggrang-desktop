---
id: 01MB6J055WF27X3DNDKB8RDH42
kind: gotcha
title: store.onEvents replay only covers events since connect; confirms pending before connect are invisible
about:
- app/src/screens/inbox/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a15
  task: inbox-event-replay
  branch: main
created: 2026-12-31T17:22:41Z
---

The event loop starts at cursor null = 'now', so host.confirm_pending emitted before the app connected never reaches the ring buffer. Seeding needs Operator::confirms exposed in the bridge (API_GAPS #19). The Inbox subscribes with explicit { replay: true }; inbox.test.tsx 'a confirm pending before the Inbox mounts' guards it via inbox-late.entry.tsx.

---
id: 01MB8CQDXXMD24RHH1HQ9D18H7
kind: fact
title: '0.51 detection: pane_list inputSchema has all_sessions (Features.pane_sessions)'
about:
- bridge/**
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a35
  task: sdk-051-sessions
  branch: main
created: 2027-01-01T10:29:01Z
---

No new tool names and no protocol version bump in 0.51, so Remote::pane_sessions reads Transport::tools() (full tools/list). The store also treats any pane with qualified_id as 0.51 (store.paneSessions). Session-follow (setMachineSession) only runs when paneSessions() is false.

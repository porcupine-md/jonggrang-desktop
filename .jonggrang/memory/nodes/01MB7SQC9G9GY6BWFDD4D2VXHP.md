---
id: 01MB7SQC9G9GY6BWFDD4D2VXHP
kind: convention
title: 'Screen tests for v4: use MockBackend.v4() (an agent in every §2 state) and pass model timings'
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-store
  branch: main
created: 2027-01-01T04:56:56Z
---

MockBackend.v4() serves mock-data/v4.ts: lead idle, worker-1 permission + host confirm c1, worker-2 question, worker-3 working, worker-4 failed (pi, gate log for 'billing'), worker-5 blocked, worker-6 done unseen, worker-7 review waiting on the user's 'product' lane. V4_AGENTS maps name → expected state. Pass createStore(mock, {model:{quietMs, tickMs, workingWindowMs, recheckMs, notify, setBadge}}) in tests. needs-input shows only after the snapshot's screen check, so wait for it (until agentView('worker-2').needsInput).

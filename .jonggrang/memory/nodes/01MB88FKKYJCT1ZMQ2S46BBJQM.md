---
id: 01MB88FKKYJCT1ZMQ2S46BBJQM
kind: decision
title: 'Sidebar activity line: asks > gate failed > Waiting on dep > last tool (working only) > program msg'
about:
- app/src/store/agentModel.ts
- app/src/shell/Sidebar.tsx
- app/src/store/agentModel.test.tsx
links: []
supersedes: []
by:
  agent: a38
  task: c6-sidebar-data
  branch: main
created: 2027-01-01T09:14:50Z
---

An idle agent's old tool call is not shown; Sidebar idleActivity (shell/status.ts) gives role-aware text instead. Unwatched working agents get their transcript read in pollActivity (ACTIVITY_POLL_MS 5 s, only after agent.transcript events), which keeps only the line and the cursor. Tests that look at agentTranscript calls must filter by agent id, because the poller calls it too.

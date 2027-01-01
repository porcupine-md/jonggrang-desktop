---
id: 01MB9MMP476X6AVHGJPR6K3R47
kind: gotcha
title: 0.53 pi agent_transcript is supported:true with 0 events until the first turn
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: lead-page-harness
  branch: main
created: 2027-01-01T22:06:34Z
---

store.transcript() falls back to the pane's scrollback while host items are empty (and the agent has a pane). watchTranscript keeps the pane watched until fetchTranscript sees the first items (txPaneUntilItems). Don't branch on `supported` alone.

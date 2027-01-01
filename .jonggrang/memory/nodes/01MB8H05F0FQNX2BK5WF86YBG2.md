---
id: 01MB8H05F0FQNX2BK5WF86YBG2
kind: fact
title: 'Real-host timings for needs-you (0.51, haiku --ask): screen parse beats host state by 1-5 s'
about:
- app/src/store/agentModel.ts
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:43:42Z
---

Stacked prompts after parallel tool calls: card +0.95 s to +4.3 s after the previous Allow while the host still says `working` for 5-6 s. Trust dialog at team start: the host never reports it (a2 state null until trusted); only the screen sweep finds it.

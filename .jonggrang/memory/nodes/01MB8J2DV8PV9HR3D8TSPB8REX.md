---
id: 01MB8J2DV8PV9HR3D8TSPB8REX
kind: convention
title: agentViews/attention keep equal objects and lists; don't mutate a view in place
about:
- app/src/store/agentModel.ts
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a41
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:02:24Z
---

views reuses the previous AgentView when sameFields holds, with equals sameRefs. lastOutput covers only the open project's agent panes, stamped at most every outputStampMs (1 s). Tests can check identity: store.agentViews() stays the same array when nothing changed.

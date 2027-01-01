---
id: 01MB8K2TDMWR14D4E2JKSM9JHH
kind: gotcha
title: An effect that reads props.task through an agent view re-runs 5x/s while the agent works
about:
- app/src/screens/agent/**
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a39
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:20:06Z
---

agentModel views change whenever an agent's output stamp moves, so any effect reading view().task (Rail's diff/task_get fetch) re-ran on every change. Key such effects on a computed of the primitive fields (id, status): the computed's equality stops the propagation.

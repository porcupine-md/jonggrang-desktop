---
id: 01MB8EM5MPHEVHFXPHTQCXF66S
kind: decision
title: 'Composer model chip: pending pick > transcript ''Set model to X'' > AgentSummary.model'
about:
- app/src/screens/agent/Composer.tsx
- app/src/screens/agent/model.ts
links: []
supersedes: []
by:
  agent: a35
  task: model-picker-sync
  branch: main
created: 2027-01-01T11:02:11Z
---

AgentSummary.model is the launch model and never follows /model. model.ts modelSwitchOf/friendlyModel/modelBudget; the pick waits props.modelConfirmMs (default 20 s) for a newer switch, then reverts with an error. The meter budget falls back to modelBudget when the host sends no context_budget.

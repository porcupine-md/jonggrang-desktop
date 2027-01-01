---
id: 01MB8QEN5VGE6GBDYT0RCKHK5P
kind: gotcha
title: 'SDK 0.52 NeedsInput drops `pending`: stacked-prompt count only in agent.state raw data.detail'
about:
- app/src/store/**
links: []
supersedes: []
by:
  agent: a40
  task: t7
  branch: main
created: 2027-01-01T13:36:28Z
---

team_status needs_input has no pending (SDK struct has no flatten). store.applyAgentState copies it from the agent.state event's raw.data.detail; agentModel.promptKeyOf keys answered prompts by state_since:pending. API_GAPS 50.

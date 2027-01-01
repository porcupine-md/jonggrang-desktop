---
id: 01MB7XTQFTD742WMB1WSG6T5WZ
kind: convention
title: Show task assignees through store.agentName(assignee), never the raw value
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a30
  task: v4-polish-3
  branch: main
created: 2027-01-01T06:08:40Z
---

team_status gives a task's assignee as the agent's name while it is on the team, and as its id (a31) once it is forgotten. store.agentName maps ids to the last known name from a per-project cache (team_status agents + events, ledger deltas; persisted under Storage key jg.agentNames when useStore creates the store; tests pass no agentNamesKey so they stay in memory), else 'former agent'. Keep the raw value for actions (onOpenAgent, filters).

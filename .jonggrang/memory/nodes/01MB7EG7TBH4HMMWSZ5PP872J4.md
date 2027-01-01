---
id: 01MB7EG7TBH4HMMWSZ5PP872J4
kind: fact
title: team_status without project is refused (project_ambiguous); team_status {project} works across sessions
about:
- app/src/store/**
- app/ext/jonggrang-native/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a27
  task: real-host-bugs
  branch: main
created: 2027-01-01T01:40:48Z
---

The store swallows it (board = null, no toast). For counts of unopened projects use store.projectTeams / projectAgentCount (Jg.teamStatusOf). Team lists include status 'gone' agents: use liveAgents().

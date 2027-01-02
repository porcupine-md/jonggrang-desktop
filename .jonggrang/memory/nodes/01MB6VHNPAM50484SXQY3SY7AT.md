---
id: 01MB6VHNPAM50484SXQY3SY7AT
kind: module
title: 'machines/rows.ts agentLines(): per-project agent rows (board for current project, agent panes for others)'
about:
- app/src/screens/machines/**
- app/src/screens/inbox/model.ts
links: []
supersedes: []
by:
  agent: a20
  task: v3-machines
  branch: main
created: 2026-12-31T20:09:32Z
---

Machines home and project page share AgentLine rows from agentLines(store, project). Only boardProject(store) (inbox projectName) has team_status; other projects fall back to panes with kind=agent and matching project. Imports paneOf/previewLine/projectName from screens/inbox/model.ts, so keep those exports stable.

---
id: 01MB7XTQFV0Q37YYW9H7J685KF
kind: convention
title: Gate the board and the sidebar agent list on store.statusLoaded(), not on board() being empty
about:
- app/src/store/store.ts
- app/src/screens/board/**
- app/src/shell/Sidebar.tsx
links: []
supersedes: []
by:
  agent: a30
  task: v4-polish-3
  branch: main
created: 2027-01-01T06:08:40Z
---

statusLoaded(project = currentProject) turns true once that project's team_status answers (project_ambiguous counts too) and resets on connect and disconnect. Before that, show skeletons (board-loading, side-agents-loading), never onboarding or 'No lead agent'. A failed team_status keeps the skeleton and shows the error toast.

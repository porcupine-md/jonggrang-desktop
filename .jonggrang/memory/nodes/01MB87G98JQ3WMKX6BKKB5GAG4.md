---
id: 01MB87G98JQ3WMKX6BKKB5GAG4
kind: convention
title: 'Pick projects by root path: store.setProject(p.path || p.name); compare with store.projectRoot()'
about:
- app/src/store/store.ts
- app/src/shell/Sidebar.tsx
- app/src/screens/machines/**
- app/src/screens/firstrun/**
links: []
supersedes: []
by:
  agent: a35
  task: session-follow
  branch: main
created: 2027-01-01T08:57:44Z
---

setProject/connect accept a root: currentProject() stays the NAME (UI, testIDs, projectTeams keys) and currentRoot/projectRoot() keeps the folder, so two projects with one name open the one picked. To mark the open project, compare p.path with store.projectRoot() (rows.ts isOpenProject, Sidebar isOpen), not p.name with currentProject().

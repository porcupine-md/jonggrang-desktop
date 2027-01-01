---
id: 01MB7EG7TA3CFTH9HJXRYSFTXZ
kind: gotcha
title: Workspace ids repeat across candi sessions; projects_list workspace counts only when its session matches
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a27
  task: real-host-bugs
  branch: main
created: 2027-01-01T01:40:48Z
---

projects_list gives each project {session, workspace}; 'w1' exists in several sessions. Use projectWorkspace(project, store.session()) which returns null for another session.

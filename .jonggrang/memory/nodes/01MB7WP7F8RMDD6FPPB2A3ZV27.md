---
id: 01MB7WP7F8RMDD6FPPB2A3ZV27
kind: gotcha
title: store.projects() is briefly empty after online with loading() false; don't treat that as 'listed'
about:
- app/src/shell/Shell.tsx
- app/src/screens/firstrun/model.ts
links: []
supersedes: []
by:
  agent: a30
  task: v4-firstrun-polish
  branch: main
created: 2027-01-01T05:48:44Z
---

The relaunch check read [] right after connecting and failed with 'project is not on devbox anymore'. The shell now passes projects to relaunchCheck only when the list is non-empty; a host with no projects times out (15 s) instead.

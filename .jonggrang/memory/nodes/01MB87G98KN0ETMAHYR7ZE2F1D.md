---
id: 01MB87G98KN0ETMAHYR7ZE2F1D
kind: convention
title: 'Machines agent rows: paneOfProject(store, pane, project), never paneInProject by name'
about:
- app/src/screens/machines/rows.ts
links: []
supersedes: []
by:
  agent: a35
  task: session-follow
  branch: main
created: 2027-01-01T08:57:44Z
---

rows.ts paneOfProject: false when project.session differs from store.session() (its panes are not listed here; the same ids belong to another session's team), and the pane must pass paneInRoot(project.path) and map to that root through projectOfPane. agentLines/projectGroups/projectMeta take a Project.

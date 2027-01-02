---
id: 01MB8GZ43M2S7XYJ9H3M9HHB8Y
kind: gotcha
title: projectSession is null until agentFeatures is read; 0.51 follows only from a stopped own session
about:
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a41
  task: v6-session-scope
  branch: main
created: 2027-01-01T11:43:07Z
---

Before features loaded, a 0.51 host looked like 0.50 and got switched on connect. projectSession now waits for agentFeatures (or qualified panes). checkStaleSession asks session_list once per session per connection and sets stoppedOwn. It runs from refreshProjects, setProject, after features load and after refreshPanes.

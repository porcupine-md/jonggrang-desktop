---
id: 01MB7EG7T9BVZS4FYS73ZJ5998
kind: gotcha
title: 'Real host: pane.project / agent.project / workspace.project are PATHS; pane.project is the cwd'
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

On a real local jonggrang these fields hold paths (e.g. /home/u/KOKO/desktop), not project names, and a plain pane's project is its cwd (can be a parent dir that is itself a recorded project). Match with store/scope.ts projectOfPane (agent.project first, then the workspace owner in this session, latest used wins), never `p.project === name`.

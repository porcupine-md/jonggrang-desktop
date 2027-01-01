---
id: 01MB86JDGPSQWHG8EKC2AR3VJW
kind: gotcha
title: pane_list covers only the operator's candi session; pane ids repeat across sessions
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a35
  task: send-project-scope
  branch: main
created: 2027-01-01T08:41:25Z
---

The operator (jonggrang mcp --operator) is bound to one candi session (--session, the machine's session). pane_list takes no project and lists only that session's panes, and ids like w1:p1 exist in every session. A team in another session therefore has agent.pane ids that point at a foreign pane. Always match panes with paneInRoot(pane, store.projectRoot()) (store/agentModel.ts): paneOfAgent and resolvePane do. Switching the machine's session (Machine page → Sessions → Switch) makes that team's panes visible.

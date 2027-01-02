---
id: 01MB7TZRXGQ38QFZT6FYHRNX02
kind: gotcha
title: AgentScreen picks the v3 AgentView whenever shell.paneFocused is a function
about:
- app/src/screens/panes/**
- app/src/screens/agent/**
- app/src/shell/Desktop.tsx
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:19:00Z
---

screens/panes/index.tsx: desktop without paneFocused renders the v4 Workspace, and with it (host splits, and also Desktop.tsx app splits) renders the v3 AgentView. The panes harness sets paneFocused so panes.test.tsx covers AgentView; workspace.entry.tsx/workspace.test.tsx cover the Workspace.

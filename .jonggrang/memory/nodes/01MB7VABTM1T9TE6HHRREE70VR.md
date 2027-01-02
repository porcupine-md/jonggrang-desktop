---
id: 01MB7VABTM1T9TE6HHRREE70VR
kind: decision
title: AgentScreen uses the v3 AgentView only when shell.hostSplit === true (not paneFocused)
about:
- app/src/screens/panes/**
- app/src/shell/**
- app/src/screens/agent/**
links: []
supersedes:
- 01MB7TZRXGQ38QFZT6FYHRNX02
by:
  agent: a31
  task: v4-shell-wiring
  branch: main
created: 2027-01-01T05:24:47Z
---

HostLayout's HostPane and screens/panes/harness.tsx set hostSplit: true. App splits (Desktop.tsx) pass paneFocused only and render the v4 Workspace. Any new host-split-like container must set hostSplit to get the v3 view.

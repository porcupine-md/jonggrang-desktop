---
id: 01MB8HZXX49X6W2RQAPBM4TZTP
kind: decision
title: 'v6 F13 keys: agents on mod+1..9 (sidebar order), views on mod+shift+B/A/I'
about:
- app/src/shell/**
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a39
  task: v6-palette-diff
  branch: main
created: 2027-01-01T12:01:02Z
---

SHORTCUTS.agent(n)=mod+n, SHORTCUTS.agentKeys=9. Board/Agents/Inbox = mod+shift+b/a/i. Linux toggleSidebar moved to ctrl+alt+b (ctrl+shift+b is the Board). Agent > Approve Task is mod+shift+enter. Sidebar sortAgentViews delegates to overlays agentOrder: change the order in one place only.

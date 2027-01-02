---
id: 01MB88YTW2CT7C8BWYH1A5RTFB
kind: gotcha
title: 'MockBackend.v50() worker-1 approval: key 3 is ''No (esc)'' from the pane parse, so it renders as approval-deny'
about:
- app/src/screens/agent/**
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a35
  task: t3
  branch: main
created: 2027-01-01T09:23:09Z
---

needsInputOfHost maps answer_keys to options but labels come from the screen parse; a 'No (esc)' option becomes the Deny button with key Escape, so tests see approval-1, approval-2, approval-deny (no approval-3).

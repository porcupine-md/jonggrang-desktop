---
id: 01MB8J2DV6GB32CYP2A5NBA2CK
kind: gotcha
title: 'createPaneController no longer feeds the pane by itself: a terminal view must call cleanup(c.attach())'
about:
- app/src/screens/panes/**
- app/src/screens/agent/Workspace.tsx
links: []
supersedes: []
by:
  agent: a41
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:02:24Z
---

Only attached views (AgentView, LivePane) start the stream/poll. A controller used for label/pane/actions (AgentPanel, DesktopPane) reads nothing. It still marks the pane visible, which affects unread, toasts and notifications but does no reads.

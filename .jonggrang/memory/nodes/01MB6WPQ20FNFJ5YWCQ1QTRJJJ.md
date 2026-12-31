---
id: 01MB6WPQ20FNFJ5YWCQ1QTRJJJ
kind: convention
title: Host split passes per-pane focus/collapse to AgentView via PaneHostApi on the shell object
about:
- app/src/shell/HostLayout.tsx
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a22
  task: v3fix-pane-chrome
  branch: main
created: 2026-12-31T20:29:46Z
---

HostLayout's HostPane spreads ctx.shell into a PaneHostApi { paneFocused, paneCollapsed, paneId } (exported from screens/panes). AgentView shows the composer only when paneFocused() (default true) and only the header when paneCollapsed(). The old hpane-header testID is gone; hpane-<id> and hpane-zoomed-<id> remain.

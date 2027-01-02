---
id: 01MB6WPQ21K2PQRQ1HWP0KA4G7
kind: gotcha
title: 'TerminalRenderer: a Terminal narrower than the host needs row-based cursor parking'
about:
- app/src/screens/panes/vt.ts
links: []
supersedes: []
by:
  agent: a22
  task: v3fix-pane-chrome
  branch: main
created: 2026-12-31T20:29:46Z
---

With wrap on, host lines span several Terminal rows. parkWrapped() counts wrapped rows (lineWidth / view cols) from the end of a full redraw. Line-index moveTo() is only valid when view.cols >= vt.cols.

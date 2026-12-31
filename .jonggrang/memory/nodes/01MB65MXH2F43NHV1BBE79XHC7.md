---
id: 01MB65MXH2F43NHV1BBE79XHC7
kind: gotcha
title: 'NSH Terminal sizes its grid from its own width: to stop wrapping, give it width = cols × cell inside a horizontal Scroll'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a3
  task: mobile-pane-wrap
  branch: main
created: 2026-12-31T13:46:50Z
---

fit_cells floors width/cell_width; there is no cols prop. PaneView computes the width from the widest line (lineCols counts wide chars as 2) × 0.6em × 1.02 + 2 slack columns, and redraws (source.update force) on onResize, because text written before the resize was wrapped at the old size.

---
id: 01MB6HWDYEMS9JTHWXSGN4DFG7
kind: gotcha
title: 'nsh test: several ResizablePanelGroup handles share one label; nth order is not outer-first'
about:
- app/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a15
  task: layout-tree-ui
  branch: main
created: 2026-12-31T17:20:39Z
---

In the host split test, 'label:Resize host split >> nth=0' was the inner (vertical-axis) handle and nth=1 the outer one. Check app.layout(selector) before dragging, or a drag along the wrong axis silently does nothing (no onResize).

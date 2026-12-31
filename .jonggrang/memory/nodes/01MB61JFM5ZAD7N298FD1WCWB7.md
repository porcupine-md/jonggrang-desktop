---
id: 01MB61JFM5ZAD7N298FD1WCWB7
kind: gotcha
title: 'Shell layout width: use min(windowSize, currentWindow().state().contentBounds.size.width)'
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a4
  task: fix-responsive
  branch: main
created: 2026-12-31T12:35:36Z
---

windowSize() is the laid-out surface size, which on GTK can stay wider than the window when content has a large min width; the window's contentBounds is the real width. Bounds is {origin, size}, not {width}. currentWindow() must be called while rendering (throws later), so grab it once in the component.

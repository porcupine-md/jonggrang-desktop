---
id: 01MB65MXH3JCG8S5XFQEC85G4J
kind: gotcha
title: nsh/test texts()/shows() skip `hidden` and h-0 Texts; use `absolute opacity-0` for test-only text
about:
- app/**/*.test.tsx
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a3
  task: mobile-pane-wrap
  branch: main
created: 2026-12-31T13:46:50Z
---

PaneView's pane-last and pane-grid Texts are absolute bottom-0 left-0 opacity-0. pane-grid reads '<cols>x<rows> <font>pt <scroll|fit|wrap> need <cols>' from the Terminal's onResize, so tests can check for no-wrap.

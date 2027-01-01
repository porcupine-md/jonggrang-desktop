---
id: 01MB8GCE778ZX413B4TJ4YBZGG
kind: gotcha
title: 'Operator pane_send defaults to Enter: always pass enter explicitly'
about:
- bridge/src/remote.rs
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:32:55Z
---

The host presses Enter unless `enter: false` is sent. bridge Remote::pane_send used to leave the field out when false, so every typed batch was submitted. Mocks never showed it; only a real host does.

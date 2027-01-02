---
id: 01MB5ZGB0KY9SH5A7PF6WP7MSF
kind: gotcha
title: Writing a signal inside effect() warns 'signal written in an effect'; key per-id state instead of resetting it
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a4
  task: screen-board-v2
  branch: main
created: 2026-12-31T11:59:28Z
---

E.g. keep {id, text} in one signal and derive the value for the current id, and wrap side-effect calls (store.openTask) in untracked().

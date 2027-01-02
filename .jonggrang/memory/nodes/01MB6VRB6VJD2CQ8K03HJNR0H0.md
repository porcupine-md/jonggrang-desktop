---
id: 01MB6VRB6VJD2CQ8K03HJNR0H0
kind: gotcha
title: A JSX const shared by two If branches (desktop + mobile) must be a factory function
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a22
  task: v3-files
  branch: main
created: 2026-12-31T20:13:11Z
---

In FilesView, pieces used in both layouts (treePane, viewer, commitBox, taskList, changesState) are `() => (...)` and called at each place. A single element instance mounted in two branches is unsafe.

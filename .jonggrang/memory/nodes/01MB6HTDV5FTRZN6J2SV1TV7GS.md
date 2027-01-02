---
id: 01MB6HTDV5FTRZN6J2SV1TV7GS
kind: gotcha
title: 'A Scroll with flex-1 inside an auto-height column renders 0 tall: its rows exist but never show'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a14
  task: files-git-ui
  branch: main
created: 2026-12-31T17:19:33Z
---

GrepPanel results were in the tree but invisible until the Scroll got an explicit height (style height from the row count).

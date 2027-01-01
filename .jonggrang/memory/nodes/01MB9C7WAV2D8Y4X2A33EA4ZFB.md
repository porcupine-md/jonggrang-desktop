---
id: 01MB9C7WAV2D8Y4X2A33EA4ZFB
kind: gotcha
title: Under ~1024 px wide the tablet layout remounts the terminal view and leaves focus mode
about:
- scripts/e2e-real/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a35
  task: app-053b
  branch: main
created: 2027-01-01T19:39:46Z
---

e2e flow 15 resizes to 1100x680 (still desktop) and clicks the terminal again after each resize. The sidebar's Shells section starts collapsed.

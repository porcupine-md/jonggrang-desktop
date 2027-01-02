---
id: 01MBAE3H0AXEEV0FDPH5RFSP8T
kind: gotcha
title: '0.54 pane_list: a named pane''s title IS its name; never show title beside the name'
about:
- app/src/screens/overlays/**
- app/src/shell/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a35
  task: shell-names-dup
  branch: main
created: 2027-01-02T05:31:35Z
---

The operator sets `name` via candi pane.rename and pane_list reports it as both `name` and `title` (title = name, else terminal title). Any UI that shows name + title (shellSubtitle) must drop a title equal to the name, or it shows twice. shellName prefers `name` so the app matches candi after a shell closes.

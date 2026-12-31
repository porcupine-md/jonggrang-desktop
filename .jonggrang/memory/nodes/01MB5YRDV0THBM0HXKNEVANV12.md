---
id: 01MB5YRDV0THBM0HXKNEVANV12
kind: convention
title: Desktop tabs and splits are app-side state, not candi tabs/split tree
about:
- docs/design/**
- app/src/shell/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a3
  task: design-desktop-v2
  branch: main
created: 2026-12-31T11:46:25Z
---

Tabs = open items per window (agent, shell, full view); splits are app-side layouts of independent panes, persisted per window. Only 'New Shell in split' calls pane_split. candi workspaces/tabs show only in the machine page, palette and inspector. See screens.md §1.4-1.5.

---
id: 01MB5Z5Z87HW54V6QR5VMEAAXD
kind: gotcha
title: 'store.currentProject() is null after connect(machine) without a project: use currentProjectName(store)'
about:
- app/src/shell/**
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a5
  task: app-shell-v2
  branch: main
created: 2026-12-31T11:53:49Z
---

src/shell/status.ts currentProjectName falls back to matching board().project (a path) against projects()[].path. Without it the sidebar shows no agents after connecting.

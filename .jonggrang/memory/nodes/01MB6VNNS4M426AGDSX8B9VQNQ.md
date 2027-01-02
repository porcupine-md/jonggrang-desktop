---
id: 01MB6VNNS4M426AGDSX8B9VQNQ
kind: convention
title: 'v3 desktop chrome testIDs: toolbar (top bar), tabstrip (chips), statusbar/status-*, side-board/side-files/side-agents'
about:
- app/src/shell/**
- app/App.test.tsx
links: []
supersedes: []
by:
  agent: a19
  task: v3-shell
  branch: main
created: 2026-12-31T20:11:43Z
---

The breadcrumb and toolbar-back/forward/pill-* are gone. Counts live in the status bar (status-working/done/failed/needs, status-where, status-offline, status-mode). Host tab chips show htab-status-<tab> when a pane needs you. Back is the menu shortcut (alt+left on Linux).

---
id: 01MB6XCXC11NAKC3SZ1Q9TCQ4T
kind: convention
title: Sidebar caches each machine's projects in Storage (jonggrang.sidebar.spaces) to list them when the machine is offline
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a17
  task: v3fix-shell-overlays-board
  branch: main
created: 2026-12-31T20:41:53Z
---

knownSpaces/rememberSpaces in shell/Sidebar.tsx; offline rows are side-known-<machine>-<project>, dimmed, meta "no agents". Also stores the last branch seen per project for the "main · N" meta.

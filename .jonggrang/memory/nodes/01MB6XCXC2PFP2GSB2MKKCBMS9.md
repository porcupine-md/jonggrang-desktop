---
id: 01MB6XCXC2PFP2GSB2MKKCBMS9
kind: fact
title: 'shell.entry has hook-second-space: adds mac-mini and an api project with one agent pane (press before hook-connect)'
about:
- app/src/shell/shell.entry.tsx
- app/src/shell/shell.test.tsx
links: []
supersedes: []
by:
  agent: a17
  task: v3fix-shell-overlays-board
  branch: main
created: 2026-12-31T20:41:53Z
---

It calls store.refreshMachines() because machines load only at startup. Use it for multi-machine / multi-project sidebar tests.

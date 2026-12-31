---
id: 01MB6HWDYFKRC5PBPTSN1YN1AM
kind: gotcha
title: Test-only text in shell.entry.tsx must not sit over the hook buttons
about:
- app/src/shell/shell.entry.tsx
links: []
supersedes: []
by:
  agent: a15
  task: layout-tree-ui
  branch: main
created: 2026-12-31T17:20:39Z
---

An absolute opacity-0 Text inside the bottom-left hook row covers id:hook-* presses (ERR covered). hook-calls sits at bottom-right of the root instead. Text has no pointerEvents prop.

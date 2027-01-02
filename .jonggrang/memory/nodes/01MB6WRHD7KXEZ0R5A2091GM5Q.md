---
id: 01MB6WRHD7KXEZ0R5A2091GM5Q
kind: gotcha
title: 'token() is typed string|number: wrap with String() for Canvas paints'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a20
  task: v3fix-icons-avatars
  branch: main
created: 2026-12-31T20:30:46Z
---

Assigning token('x') straight to cx.strokeStyle fails nsh check (TS2322: number is not CanvasPaint).

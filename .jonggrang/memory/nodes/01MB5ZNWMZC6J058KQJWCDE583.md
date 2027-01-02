---
id: 01MB5ZNWMZC6J058KQJWCDE583
kind: gotcha
title: 'Command/CommandPalette lists are virtualized: rows below max-h-80 aren''t in app.texts()'
about:
- app/src/screens/**
- app/src/shell/**
- app/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a9
  task: screen-overlays-v2
  branch: main
created: 2026-12-31T12:02:30Z
---

In tests, scope with a query (e.g. open the overlays palette with '>' for commands) before asserting on rows near the end of a long list.

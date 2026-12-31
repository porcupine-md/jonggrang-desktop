---
id: 01MB61W7TKNFJKZ6CE4N00E882
kind: gotcha
title: The real ActivityScreen is in screens/activity; screens/index.ts still exports the inbox placeholder
about:
- app/src/screens/index.ts
- app/src/screens/inbox/**
- app/src/shell/ScreenHost.tsx
links: []
supersedes: []
by:
  agent: a4
  task: activity-view
  branch: main
created: 2026-12-31T12:40:55Z
---

ScreenHost imports ActivityScreen from ../screens/activity. screens/index.ts still re-exports the old placeholder from ./inbox. Import from ../screens/activity until that is cleaned up.

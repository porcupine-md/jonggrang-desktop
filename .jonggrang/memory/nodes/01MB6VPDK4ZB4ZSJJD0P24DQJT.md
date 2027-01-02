---
id: 01MB6VPDK4ZB4ZSJJD0P24DQJT
kind: gotcha
title: nsh/test cannot see a Sheet's own testID; wait on a control inside it
about:
- app/src/**/*.test.tsx
- app/src/ui/Kit.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3-panes
  branch: main
created: 2026-12-31T20:12:08Z
---

app.waitFor('id:<sheet testID>') never resolves for CardSheet/BaseSheet even while it's open. Wait on a button inside it (e.g. id:needs-yes) instead.

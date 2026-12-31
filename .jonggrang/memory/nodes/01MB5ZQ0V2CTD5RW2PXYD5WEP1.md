---
id: 01MB5ZQ0V2CTD5RW2PXYD5WEP1
kind: gotcha
title: 'nsh/test expect has no toBeUndefined / .resolves.toBeUndefined: use toBe(undefined)'
about:
- app/src/**/*.test.ts*
links: []
supersedes: []
by:
  agent: a5
  task: mock-clone-undefined
  branch: main
created: 2026-12-31T12:03:07Z
---

Using toBeUndefined fails `nsh check` with TS2339, which breaks every app/ gate, not just yours. Await the value and use toBe(undefined).

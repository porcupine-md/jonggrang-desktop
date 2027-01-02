---
id: 01MB88FNFDW4AJQGF8VG5VFWZ9
kind: gotcha
title: 'nsh/base Menu items: press `${menuTestID}-${id}` in tests, not chooseMenuItem; several composers need `id:x >> id:y`'
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a36
  task: c2-composer
  branch: main
created: 2027-01-01T09:14:52Z
---

chooseMenuItem only works for context menus. Duplicate testIDs (three composers on one screen) make press fail: scope with `id:<composer testID> >> id:composer-send`. The Composer takes a testID prop (default 'composer').

---
id: 01MB6VW0XDR4NKDRKW7K4948FP
kind: gotcha
title: nsh test viewStyle reports radius as cornerRadii [tl,tr,br,bl], not borderRadius
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a20
  task: t1
  branch: main
created: 2026-12-31T20:15:11Z
---

expect(app.viewStyle(sel)?.cornerRadii).toEqual([12,12,12,12]). Also app.texts(sel) under a Command list joins rows into one string; use app.texts() (whole screen) to check a single text node such as a keycap.

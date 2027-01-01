---
id: 01MB8KJP0ARHDTGJRH8WVN9WSZ
kind: gotcha
title: nsh test app.texts('id:X') on a Scroll container returns [] (Scroll content not included)
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a35
  task: v6-firstrun-transcript
  branch: main
created: 2027-01-01T12:28:45Z
---

To check row order inside a Scroll, filter app.texts() (the whole screen) instead. The first-run project list is inside Scroll testID firstrun-project-list.

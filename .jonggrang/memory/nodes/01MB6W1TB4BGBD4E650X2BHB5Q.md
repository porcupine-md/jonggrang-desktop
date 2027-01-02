---
id: 01MB6W1TB4BGBD4E650X2BHB5Q
kind: gotcha
title: 'To test a NavPage `header` at phone size, open with platform: "linux" (390 wide)'
about:
- app/src/**/*.test.tsx
- app/src/shell/Mobile.tsx
links: []
supersedes: []
by:
  agent: a22
  task: mobile-agent-header
  branch: main
created: 2026-12-31T20:18:21Z
---

Headless at the default platform (ios) uses the system header, so the app `header` is never on screen and 'no double header' assertions pass vacuously. open(ENTRY, {width:390, height:844, platform:"linux"}) still lays out as mobile and does draw the `header`.

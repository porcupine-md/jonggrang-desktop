---
id: 01MBB4VJ4BFSC22ZQ7CNBDD7M3
kind: gotcha
title: NavPage `header` is desktop/web only; on iOS/Android headerVisible (default true) draws the system bar
about:
- app/src/shell/Mobile.tsx
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a35
  task: mobile-header-band
  branch: main
created: 2027-01-02T12:09:11Z
---

A NavPage with header={undefined} and headerVisible true shows an empty ~56 dp system toolbar on Android. Set headerVisible false where the screen draws its own title, and give pushed pages title/headerRight for the system bar. Without a system header, the page draws under the status bar: add paddingTop env(safe-area-inset-top) yourself.

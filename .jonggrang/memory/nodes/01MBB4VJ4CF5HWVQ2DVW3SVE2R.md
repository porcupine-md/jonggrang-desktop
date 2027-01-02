---
id: 01MBB4VJ4CF5HWVQ2DVW3SVE2R
kind: gotcha
title: 'Android NavPage has a lighter native background: give it bg-background'
about:
- app/src/shell/Mobile.tsx
links: []
supersedes: []
by:
  agent: a35
  task: mobile-header-band
  branch: main
created: 2027-01-02T12:09:11Z
---

Padding inside an unfilled NavPage (for example pb-20 under the floating pill bar) shows the lighter native page colour as a band on Android. Fill the NavPage itself.

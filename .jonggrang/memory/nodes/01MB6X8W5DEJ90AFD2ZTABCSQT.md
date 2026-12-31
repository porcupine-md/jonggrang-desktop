---
id: 01MB6X8W5DEJ90AFD2ZTABCSQT
kind: convention
title: 'Phone routes that own their chrome (agent, view files): no NavPage header, no pill nav'
about:
- app/src/shell/Mobile.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-mobile-agent
  branch: main
created: 2026-12-31T20:39:41Z
---

Mobile.tsx ownsChrome(route): headerVisible=false, no header, no pb-20, and the bottombar is hidden while the current tab's top route is one of them. A new full-screen phone route that draws its own ‹ header should be added to ownsChrome. Tests: src/shell/mobile-chrome.test.tsx.

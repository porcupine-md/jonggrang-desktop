---
id: 01MB6W1TB3WN4DEFNX89MCDWRJ
kind: convention
title: 'Mobile agent routes: LivePane owns the header; Mobile.tsx sets headerVisible=false and no NavPage header'
about:
- app/src/shell/Mobile.tsx
- app/src/screens/panes/LivePane.tsx
- app/src/shell/shell.test.tsx
links: []
supersedes: []
by:
  agent: a22
  task: mobile-agent-header
  branch: main
created: 2026-12-31T20:18:21Z
---

Shell header elements (mobile-back, mobile-search, mobile-panes) are gone on agent routes. MobilePanes was deleted: use LivePane's live-map button and the map-<pane id slug> buttons in the pane-map sheet. Back goes through shell.back → MobileNav.back.

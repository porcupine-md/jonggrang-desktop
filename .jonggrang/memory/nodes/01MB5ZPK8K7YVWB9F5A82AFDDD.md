---
id: 01MB5ZPK8K7YVWB9F5A82AFDDD
kind: gotcha
title: 'NSH base ContextMenu: `items` is mobile-only; desktop needs MenuItem children'
about:
- app/src/ui/Overlays.tsx
- app/src/**
links: []
supersedes: []
by:
  agent: a4
  task: ui-contextmenu-desktop
  branch: main
created: 2026-12-31T12:02:53Z
---

Pass both: `items` (native iOS/Android menu) and drawn MenuItem children (desktop). ui ContextMenu now does this; children get testID `${testID}-${id}`. Desktop submenus are not drawn.

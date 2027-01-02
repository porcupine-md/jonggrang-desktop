---
id: 01MB5ZNWMYK71CX2QEV95NMQ0A
kind: gotcha
title: 'ui ContextMenu (src/ui/Overlays.tsx) opens nothing on desktop: base ContextMenu uses `items` only on iOS/Android'
about:
- app/src/ui/**
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a9
  task: screen-overlays-v2
  branch: main
created: 2026-12-31T12:02:30Z
---

Desktops draw the menu from children MenuItems. Use screens/overlays ItemContextMenu, or base ContextMenu with both items and children. In tests: app.rightClick on the trigger's inner view testID (not the ContextMenu's testID), then app.press('text:<label>'); app.menu()/chooseMenuItem only see native Menu.popup menus.

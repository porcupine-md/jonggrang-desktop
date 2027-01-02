---
id: 01MB5ZNWN0VMTM2E86R9STVMCK
kind: module
title: 'screens/overlays: `overlays` controller + <Overlays menu={() => buildMenu(cmds())}> (palette, sessions, shortcuts)'
about:
- app/src/screens/overlays/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a9
  task: screen-overlays-v2
  branch: main
created: 2026-12-31T12:02:30Z
---

The shortcuts sheet and the palette's Commands section are generated from the menu tree passed in, so add new shortcuts to the shell menu and both pick them up. ItemContextMenu wraps rows for agent/shell/project/machine menus (§5.8).

---
id: 01MB5ZWHD49W9GF79SA3N30F6G
kind: convention
title: 'Overlays on Copy()ed screens: absolute children appended to the screen root'
about:
- design/**
links: []
supersedes: []
by:
  agent: a3
  task: pencil-desk-c
  branch: main
created: 2026-12-31T12:06:08Z
---

Scrim ($scrim, or $crust at opacity 0.4 on tablet), dialogs, menus and the tablet sidebar are layoutPosition:absolute children at the end of the top-level screen frame. Moving the Sidebar out of Body that way turns it into an overlay. To add a bar such as the macOS menu bar, insert it at index 0 and set Body height to fill_container.

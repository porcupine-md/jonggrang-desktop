---
id: 01MB88DPKA3ANFAYPN4FSHNZR7
kind: convention
title: Palette rows can carry mark {kind:'icon', icon, tone}; every command gets one (default chevron)
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a37
  task: c5-inbox-firstrun-palette
  branch: main
created: 2027-01-01T09:13:48Z
---

entries.ts command() takes icon/tone; PaletteMarkView draws it with testID mark-icon-<name>. Use icons, not letter squares, for tasks (kanban), files (file) and shells (square-terminal).

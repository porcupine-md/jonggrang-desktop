---
id: 01MB7V563XB1SAYQQ1GHGPX2KQ
kind: convention
title: '§4 keymap: shell/menu.ts keymap() rows {id, group, action, keys[]} feed the ⌘/ sheet and palette shortcuts'
about:
- app/src/shell/menu.ts
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-palette
  branch: main
created: 2027-01-01T05:21:57Z
---

Overlays takes keymap={keymap} (screens don't import shell). Palette commands look shortcuts up with keyOf(keymap, id, index?) from overlays/keymap.ts. Sheet columns are SHEET_COLUMNS by group; the Help group's 'shortcuts' row shows in the sheet title. Add a key to the §4 table there, not in screens.

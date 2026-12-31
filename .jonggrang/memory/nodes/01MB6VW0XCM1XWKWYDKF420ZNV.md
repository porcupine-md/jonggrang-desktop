---
id: 01MB6VW0XCM1XWKWYDKF420ZNV
kind: convention
title: 'v3 palettes: use overlays/Palette.tsx V3Palette with PaletteRow.mark/status/shortcut, not ui CommandPalette glyphs'
about:
- app/src/screens/overlays/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a20
  task: t1
  branch: main
created: 2026-12-31T20:15:11Z
---

PaletteRow (entries.ts) adds mark {harness|avatar|status|letter}, status (right StatusIndicator), shortcut (mono keycap, formatted) and destructive. ui CommandPalette is still the v2 mono one. taskV3Status maps task status to V3Status. Exported from screens/overlays/index.

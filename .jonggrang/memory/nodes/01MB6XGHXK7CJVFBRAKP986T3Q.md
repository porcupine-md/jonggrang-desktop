---
id: 01MB6XGHXK7CJVFBRAKP986T3Q
kind: convention
title: IconButton icon= and iconFor() already draw glyph stand-ins; only raw Text/Label glyphs need swapping
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a18
  task: v3-icon-adoption
  branch: main
created: 2026-12-31T20:43:53Z
---

GLYPH_ICONS in ui/Icons.tsx maps ⌕ ▤ ▦ ⌂ ⚙ › … to Icon names. IconButton and the split-header itemGlyph go through iconFor, so VIEW_GLYPHS and icon="▤" render as drawn icons. When you grep for stand-ins, change only literal Text/Label glyphs; use <Icon name=… tone=…>.

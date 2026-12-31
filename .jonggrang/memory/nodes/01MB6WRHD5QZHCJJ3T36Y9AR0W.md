---
id: 01MB6WRHD5QZHCJJ3T36Y9AR0W
kind: convention
title: 'Icons: use <Icon name=…> from src/ui (Canvas + Lucide Path2D), never Unicode glyphs'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a20
  task: v3fix-icons-avatars
  branch: main
created: 2026-12-31T20:30:46Z
---

src/ui/Icons.tsx strokes Lucide path data (24-unit box, 1.75 stroke) on a Canvas in a token colour (tone= v3 tone or color= token name). IconButton accepts an icon name or a known stand-in glyph (GLYPH_ICONS: ⌕ ◧ ◫ ◨ ▭ ▦ ▤ ⋯ + ‹ › ⚙ ☰ ✕ ⌂) and draws it. To add an icon, add its path data to ICON_PATHS. In tests an icon is a layoutTree node of type 'canvas' with no text. Canvas reads token() inside draw and calls colorScheme() so it redraws when the theme changes.

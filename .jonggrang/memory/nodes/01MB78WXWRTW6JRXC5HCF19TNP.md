---
id: 01MB78WXWRTW6JRXC5HCF19TNP
kind: fact
title: App icon and toolbar Logo share one temple pixel grid (TEMPLE_GRID in app/src/ui/Logo.tsx)
about:
- app/assets/icon*
- app/src/ui/Logo.tsx
- design/previews/icon*
links: []
supersedes: []
by:
  agent: a26
  task: logo-icon
  branch: main
created: 2027-01-01T00:02:52Z
---

app/assets/icon.svg is generated from the same 27x36 grid: 16pt cells at offset (296,224) on a 1024 canvas, tile rect 100..924 with rx 186, amber #facb61 / cream #fbf4d3. If you change the mark, change both, and re-render the PNGs with GdkPixbuf (librsvg), not ImageMagick. Don't use shape-rendering=crispEdges: it makes the thin runs vanish at 16/32px.

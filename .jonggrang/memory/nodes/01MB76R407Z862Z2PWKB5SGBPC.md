---
id: 01MB76R407Z862Z2PWKB5SGBPC
kind: gotcha
title: ImageMagick's built-in SVG renderer drops gradients and stroked arcs; render SVGs with GdkPixbuf
about:
- app/assets/**
- design/previews/**
links: []
supersedes: []
by:
  agent: a24
  task: app-icon
  branch: main
created: 2026-12-31T23:25:18Z
---

magick icon.svg out.png gave a black tile with no glyph. python3 with gi GdkPixbuf (Pixbuf.new_from_file_at_size(svg, w, h).savev(png,'png',[],[])) renders through the librsvg loader and matches what nsh package produces. rsvg-convert, inkscape and PIL aren't installed.

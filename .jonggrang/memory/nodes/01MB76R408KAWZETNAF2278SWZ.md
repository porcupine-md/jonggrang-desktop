---
id: 01MB76R408KAWZETNAF2278SWZ
kind: fact
title: App icon source is app/assets/icon.svg; nsh.json points at the SVG, not the PNG
about:
- app/assets/icon*
- app/nsh.json
links: []
supersedes: []
by:
  agent: a24
  task: app-icon
  branch: main
created: 2026-12-31T23:25:18Z
---

nsh package rasterises the SVG for Linux (AppDir .DirIcon, hicolor 256x256 PNG, .deb). icon-1024.png is only an export: regenerate it, and design/previews/icon.png, whenever the SVG changes.

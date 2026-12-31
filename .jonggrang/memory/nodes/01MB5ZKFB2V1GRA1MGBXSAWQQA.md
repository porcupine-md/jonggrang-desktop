---
id: 01MB5ZKFB2V1GRA1MGBXSAWQQA
kind: gotcha
title: Pencil TakeScreenshot of a sub-frame renders light; screenshot the whole themed screen frame
about:
- design/**
links: []
supersedes: []
by:
  agent: a3
  task: pencil-desk-b
  branch: main
created: 2026-12-31T12:01:11Z
---

The dark theme ({mode:'dark'}) is set on the top-level screen frame. A screenshot of an inner node (e.g. a diff viewer) loses it and renders with light values, so save previews from the top-level frame only.

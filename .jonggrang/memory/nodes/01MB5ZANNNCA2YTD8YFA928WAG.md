---
id: 01MB5ZANNNCA2YTD8YFA928WAG
kind: gotcha
title: Update(id,{fill:undefined}) does not clear a frame fill in Pencil
about:
- design/**
links: []
supersedes: []
by:
  agent: a3
  task: pencil-desk-a
  branch: main
created: 2026-12-31T11:56:23Z
---

To un-highlight a copied sidebar row, set fill to the parent's colour ($sidebar). Setting fill to undefined left the old $sidebar-accent in place.

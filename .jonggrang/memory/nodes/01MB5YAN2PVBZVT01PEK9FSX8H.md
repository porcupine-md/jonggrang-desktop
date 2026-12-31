---
id: 01MB5YAN2PVBZVT01PEK9FSX8H
kind: gotcha
title: 'Pencil previews: Export writes on the pen.dev Mac; save TakeScreenshot PNGs instead'
about:
- design/**
links: []
supersedes: []
by:
  agent: a5
  task: pencil-mobile
  branch: main
created: 2026-12-31T11:38:53Z
---

execute Export() writes under /Users/el/.pencil/documents/<doc>/ on the Mac, not in this Linux checkout. TakeScreenshot images are saved locally as tool-results/mcp-local-pencil-blob-*.png; copy those into design/previews/ (use "detail" for ~1x 390x844 renders of mobile frames).

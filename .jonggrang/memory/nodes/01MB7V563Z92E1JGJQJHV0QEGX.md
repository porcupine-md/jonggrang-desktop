---
id: 01MB7V563Z92E1JGJQJHV0QEGX
kind: gotcha
title: Palette footer overflows at Linux key widths; the test checks goto-shortcuts is not clipped
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-palette
  branch: main
created: 2027-01-01T05:21:57Z
---

At 640pt wide with gap-2 and px-3 it just fits. A longer hint label clips the right end silently (layout().clipped).

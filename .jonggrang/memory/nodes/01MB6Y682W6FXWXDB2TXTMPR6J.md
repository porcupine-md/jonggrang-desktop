---
id: 01MB6Y682W6FXWXDB2TXTMPR6J
kind: convention
title: Pill statuses (Needs you / Failed) go in a palette row's `status`, never its `mark`
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a18
  task: v3fix2-shell
  branch: main
created: 2026-12-31T20:55:43Z
---

V3Palette's mark column is 20pt wide: a StatusIndicator pill there overflows left over the label (the 'eeds you api-auth' bug). Use mark kind 'status' only for dot/spinner states; put the status in PaletteRow.status, which draws at the right.

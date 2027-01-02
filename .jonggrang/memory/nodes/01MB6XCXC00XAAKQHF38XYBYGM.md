---
id: 01MB6XCXC00XAAKQHF38XYBYGM
kind: gotcha
title: nsh Command inside a flex-1 container needs class="flex-1 flex-col" or a flex-1 listClass collapses to 0 height
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a17
  task: v3fix-shell-overlays-board
  branch: main
created: 2026-12-31T20:41:53Z
---

V3Palette fill on phones showed no results: the Command root was content-sized. Pass class to Command when the list should fill.

---
id: 01MB5ZGJ8XCNM7Z7HTF4WHCAXA
kind: gotcha
title: ui Sheet/BottomSheet detents must be NSH detents, not numbers
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a8
  task: screen-panes-v2
  branch: main
created: 2026-12-31T11:59:36Z
---

Passing [0.5, 1] warns 'Sheet.detents expected medium/large/{fraction}'. Omit detents, or pass [{fraction:0.5},'large'] cast as any.

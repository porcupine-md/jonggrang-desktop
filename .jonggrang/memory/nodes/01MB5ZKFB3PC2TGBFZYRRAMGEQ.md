---
id: 01MB5ZKFB3PC2TGBFZYRRAMGEQ
kind: convention
title: 'Desktop full views (04-06): view header + fixed-width columns + inspector/detail pattern'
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

Board/Files/Memory frames use a 56pt View Header (title 18/600, scope dropdown, segmented control, spacer, actions). Table rows use fixed-width text columns (textGrowth fixed-width) plus a 96pt actions column on every row, so an inline button on the selected row doesn't shift the columns. Memory hides the inspector and shows its detail in the view.

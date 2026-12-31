---
id: 01MB5Y019SZK9WASSCVCQDDMRY
kind: gotcha
title: Top-level frames on page 01 had fixed heights and clipped new rows
about:
- design/**
links: []
supersedes: []
by:
  agent: a3
  task: pencil-system
  branch: main
created: 2026-12-31T11:33:05Z
---

Type & Status (pt48H) and Components (u4VFs9) are now height fit_content. When adding sections to a top-level frame, check ctx.problems for 'fully clipped' and set fit_content. Node screenshots of children render without the frame's dark theme, so screenshot the whole frame to judge colours.

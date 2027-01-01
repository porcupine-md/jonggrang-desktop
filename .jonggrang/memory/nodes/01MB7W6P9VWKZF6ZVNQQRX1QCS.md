---
id: 01MB7W6P9VWKZF6ZVNQQRX1QCS
kind: gotcha
title: Operator `diff` returns JSON {commit, diff}, not patch text; use backend diffText
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-realhost-check
  branch: main
created: 2027-01-01T05:40:15Z
---

The real host answers diff as JSON text. backend.diff unwraps it with diffText (exported from store). The mock returns plain patch text, so mock tests never caught that the drawer/rail/Files diffs were empty on a real host.

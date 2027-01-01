---
id: 01MB7V563YZ9C61PFQ7KHKMPSZ
kind: gotcha
title: 'v4 palette filters itself (filterable=false) and its list is virtualized: off-screen rows are absent from texts'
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

visibleEntries() does prefix scoping plus word matching, and an empty query caps Commands at 8. In tests, type a query to bring up Files and far commands. app.texts('id:goto') returns one joined string: use app.texts() to check single keycaps.

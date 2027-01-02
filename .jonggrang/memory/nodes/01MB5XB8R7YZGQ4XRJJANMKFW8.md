---
id: 01MB5XB8R7YZGQ4XRJJANMKFW8
kind: gotcha
title: Operator API lacks pane geometry, ANSI pane output and OSC 7501 records
about:
- docs/design/**
- app/**
- bridge/**
links: []
supersedes: []
by:
  agent: a4
  task: design-spec
  branch: main
created: 2026-12-31T11:21:45Z
---

pane_list is flat (no split tree or zoom), pane_read is plain text, and blocked kind/msg/progress is only in candi's socket API. See docs/design/screens.md section 6 (G1-G14) for the fallbacks.

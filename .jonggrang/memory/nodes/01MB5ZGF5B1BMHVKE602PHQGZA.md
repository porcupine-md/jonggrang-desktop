---
id: 01MB5ZGF5B1BMHVKE602PHQGZA
kind: gotcha
title: Writing a signal inside effect() warns 'a signal was written in an effect'. Load data from event handlers instead
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a5
  task: screen-files-v2
  branch: main
created: 2026-12-31T11:59:33Z
---

In FilesView the By Task diff is loaded in the segment onChange (setSegment), not in an effect.

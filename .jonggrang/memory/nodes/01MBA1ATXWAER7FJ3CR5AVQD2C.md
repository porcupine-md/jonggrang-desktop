---
id: 01MBA1ATXWAER7FJ3CR5AVQD2C
kind: gotcha
title: 'check-path-casing.sh reads the git index: stage a rename''s deletion or it keeps failing locally'
about:
- scripts/check-path-casing.sh
- app/src/**
links: []
supersedes: []
by:
  agent: a35
  task: ci-md-casing
  branch: main
created: 2027-01-02T01:48:23Z
---

The script uses `git ls-files`, so after `mv Old.tsx New.tsx` the old path stays listed until you run `git rm --cached <old path>` (only your own leased path) or task_done commits it. It also flags module specifiers that differ only by case (Foo.tsx vs foo.ts), not only identical paths. Give component files a stem distinct from sibling modules.

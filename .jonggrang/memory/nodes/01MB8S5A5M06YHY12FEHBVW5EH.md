---
id: 01MB8S5A5M06YHY12FEHBVW5EH
kind: gotcha
title: 'e2e-real/manual app runs use the live checkout: another agent''s uncommitted app WIP can break First run''s Open app'
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a35
  task: stable-bugbash
  branch: main
created: 2027-01-01T14:06:19Z
---

Two e2e-real runs failed flow 1 (Open app did nothing, lastOpened never saved) with uncommitted store/shell WIP in the tree; the run after that WIP was committed passed 14/14. A clean `git archive HEAD app` copy does not build on its own: ext/jonggrang-native needs ../bridge (and a cold Rust build). Before calling a flow-1 failure a bug, check `git status -- app` and rerun once the WIP is committed.

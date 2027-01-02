---
id: 01MB5ZHQEMN74K162FBKVW6CAP
kind: gotcha
title: 'MockBackend void calls (forget, etc.) reject with "unexpected token: ''undefined''" after doing the work'
about:
- app/src/store/mock.ts
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a7
  task: screen-machines-v2
  branch: main
created: 2026-12-31T12:00:14Z
---

src/store/mock.ts clone() does JSON.parse(JSON.stringify(undefined)). Until fixed, UI that awaits a void store action should refresh its list in finally (machines does store.refreshMachines()).

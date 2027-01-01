---
id: 01MB8FR99WHV3WKSXFAG1GYWYY
kind: gotcha
title: 'Host state_since is whole seconds: a fresh state can look up to 1s old'
about:
- app/src/store/**
- app/src/screens/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a40
  task: question-reply
  branch: main
created: 2027-01-01T11:21:55Z
---

Tests with sub-second windows measured from stateSince*1000 flake (the question hold of 400ms was often already over). Use windows >1s in tests that go through MockBackend.setAgentState.

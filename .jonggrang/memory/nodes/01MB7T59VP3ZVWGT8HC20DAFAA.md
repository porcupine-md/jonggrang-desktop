---
id: 01MB7T59VP3ZVWGT8HC20DAFAA
kind: gotcha
title: 'MockBackend.v4 review_list is static: reviewApprove does not remove the approval'
about:
- app/src/store/mock.ts
- app/src/screens/inbox/**
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-inbox
  branch: main
created: 2027-01-01T05:04:33Z
---

mock reviewApprove only sets the task status; reviewQueue() keeps api-auth, so the inbox review item stays. Tests can't assert a review item leaving until the mock updates reviewQueue.

---
id: 01MB8QEN5XH0VYQN2KPA0FKMNG
kind: decision
title: 'refreshTaskLedger waits for the first board: hostTaskDetail() needs team_status tasks to tell 0.52 from older'
about:
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a40
  task: t7
  branch: main
created: 2027-01-01T13:36:28Z
---

With no board yet it sets ledgerStale and returns; refreshTeam runs it again after board.set. Otherwise the ledger call goes out once on a 0.52 host (refreshProjects calls it before the board).

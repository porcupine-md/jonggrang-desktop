---
id: 01MB8R0PXMY4RJ6WW5EC0QZEKC
kind: gotcha
title: Operator task events flow only for a project whose team runs and is in the operator's session scope
about:
- design/v6-PERF.md
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a39
  task: t8
  branch: main
created: 2027-01-01T13:46:19Z
---

task_add needs a board (`jonggrang up --no-start` makes one), but no task.* events reach events_history or the push feed until the team runs (`jonggrang up -s <own session> --lead claude:haiku --no-kickoff`) and the operator's session is that session. An operator call pinned to a session starts it again after `jonggrang down`, and only the lead can stop it.

---
id: 01MB7RZP7M6DZAYG9ND2DQPK0Y
kind: gotcha
title: nsh has no onCleanup; use cleanup(fn). Pressing a disabled button fails an nsh test
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-first-run
  branch: main
created: 2027-01-01T04:44:00Z
---

import { cleanup } from 'nsh'. app.press on a disabled view throws 'is disabled'; assert the state another way.

---
id: 01MB9P3HMNGHDHJ0X015V1G528
kind: gotcha
title: 'machines.entry mock: a successful machineInstall clears sshFailures[target], so reconnect succeeds instantly'
about:
- app/src/screens/machines/machines.entry.tsx
- app/src/screens/machines/machines.test.tsx
links: []
supersedes: []
by:
  agent: a35
  task: gaps-audit-053b
  branch: main
created: 2027-01-01T22:32:10Z
---

The done text (installDoneText) is replaced almost at once when the card goes online, so the test asserts the machine's projects instead, and covers the texts with a pure test. me@noinst is the failing-install target.

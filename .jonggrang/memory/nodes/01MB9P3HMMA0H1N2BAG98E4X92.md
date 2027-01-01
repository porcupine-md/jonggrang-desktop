---
id: 01MB9P3HMMA0H1N2BAG98E4X92
kind: decision
title: StdioProblem's onInstall/onInstalled is the one place for "Install jonggrang on <host>" (0.53 machine install)
about:
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a35
  task: gaps-audit-053b
  branch: main
created: 2027-01-01T22:32:10Z
---

Callers pass onInstall only for ssh machines when store.canMachineInstall() (desktop + local jonggrang + a core with machineInstall); onInstalled reconnects. The install.sh command always stays below as the fallback. testIDs: <problem>-install-run / -install-done / -install-error.

---
id: 01MB76BATG9B3XFMCSGBHG7SYE
kind: convention
title: Machines screen testIDs use machineSlug(name)
about:
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a24
  task: ssh-local-ui
  branch: main
created: 2026-12-31T23:18:19Z
---

MachineSection testIDs are machine-${machineSlug(name)}-…: lower-cased, runs of other characters as '-' ("This computer" → machine-this-computer, me@nojg → machine-me-nojg). Machine kind comes from model.machineKind (kind ?? transport).

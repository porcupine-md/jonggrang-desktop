---
id: 01MB6HW7N518Z4KKMHB7AR8X8V
kind: gotcha
title: pairWithProgress calls onStep synchronously before returning the handle
about:
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a12
  task: machines-host-ui
  branch: main
created: 2026-12-31T17:20:32Z
---

The first step (connecting) fires inside pairWithProgress, so an onStep closure that checks `handle === h` hits a TDZ error ('h is not initialized'). Use a per-attempt counter instead (machines/Pairing.tsx).

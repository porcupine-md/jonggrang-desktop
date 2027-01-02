---
id: 01MB8RB3BK0TDCZAHESGBSVSJT
kind: gotcha
title: 'nsh dev server rebuilds on any app/ edit: don''t edit app/ during a real-host soak'
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T13:52:00Z
---

nsh run in the live checkout shows 'Update ready · Reload' (or reloads) when any file under app/ changes, including other agents' edits; long real-host runs are perturbed. Note it in results.

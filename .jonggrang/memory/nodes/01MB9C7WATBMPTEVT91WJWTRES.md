---
id: 01MB9C7WATBMPTEVT91WJWTRES
kind: gotcha
title: '0.53 team_status: an agent at the trust prompt has state idle, status needs-trust'
about:
- scripts/e2e-real/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: app-053b
  branch: main
created: 2027-01-01T19:39:46Z
---

Read status needs-trust before state (scripts/e2e-real/e2e.py st()); a check on state alone treats an untrusted agent as idle.

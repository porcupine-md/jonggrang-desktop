---
id: 01MB76BATFP4PZDTWS959H252R
kind: gotcha
title: 'Stdio error [code] follows an SDK prefix: search for it anywhere'
about:
- app/src/ui/errors.ts
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a24
  task: ssh-local-ui
  branch: main
created: 2026-12-31T23:18:19Z
---

Connection errors from ssh/local arrive as e.g. 'not paired with the host: [ssh_auth] ssh me@box: …' (conn.reason or a rejected promise). parseError only reads a leading [code]; use ui/errors.ts stdioError(), which errorText() now calls first. An auth/host-key failure is state not_paired, not a pairing problem.

---
id: 01MB6WRDA15Z3FA8NR56P3WEVJ
kind: gotcha
title: '/tmp (tmpfs) near the per-user quota: Bash output can fail with EDQUOT'
about:
- app/**
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-machines
  branch: main
created: 2026-12-31T20:30:41Z
---

Other sessions' scratch dirs fill /tmp/claude-1001. Redirect long command output (nsh check/test) to a file under ~/.cache and print only its tail; don't delete other sessions' scratch dirs.

---
id: 01MB8Q28SSFTW7164SPNECVDP0
kind: convention
title: 'e2e-real runs: E2E_BASE=<scratchpad> scripts/e2e-real/run.sh; each leaves a stopped candi session for the lead'
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-e2e
  branch: main
created: 2027-01-01T13:29:42Z
---

Workers can't remove candi sessions. Send the printed SESSION TO STOP names to the lead. Don't pkill -f with a pattern that matches your own shell; send TERM to the e2e.py pid, and run.sh's trap tears everything down.

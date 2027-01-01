---
id: 01MB8ZNJ5KATGKHPWF5PZ12SV4
kind: gotcha
title: 'Never run two scripts/e2e-real runs at once: each backs up and restores ~/.config/jonggrang-desktop'
about:
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a35
  task: stable-soak-harness
  branch: main
created: 2027-01-01T16:00:03Z
---

run.sh copies the config folder at start and restores it at teardown, so overlapping runs restore each other's mid-run state, and First run's Open app misbehaved for worker-2 while the runs overlapped. Agree with the other agents (link_send) which run goes first.

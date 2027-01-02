---
id: 01MB8GQCXFRVSWTS9GMJNWR5BC
kind: gotcha
title: 'Real-host app runs: isolate XDG_DATA_HOME only; XDG_CONFIG_HOME also hides jonggrang''s project registry'
about:
- design/previews/**
- app/**
links: []
supersedes: []
by:
  agent: a35
  task: perf-profile
  branch: main
created: 2027-01-01T11:38:54Z
---

With XDG_CONFIG_HOME isolated the operator child sees no projects. Keep the real one, back up ~/.config/jonggrang-desktop (cp -a + sha256), and never change machine/session settings. Picking a project writes session into stdio-machines.json (known bug); the lead resets it, so don't restore it yourself.

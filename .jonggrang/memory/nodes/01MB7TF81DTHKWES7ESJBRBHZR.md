---
id: 01MB7TF81DTHKWES7ESJBRBHZR
kind: decision
title: 'v4 desktop: FirstRun shows until shellEntered is true; test entries set it'
about:
- app/src/shell/**
- app/src/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a30
  task: v4-shell
  branch: main
created: 2027-01-01T05:09:58Z
---

Shell.tsx exports the signal shellEntered. FirstRun's onOpen sets it, and so does a connection that already exists when the shell mounts. It goes back to false when conn().machine becomes null. Desktop test entries that connect the mock directly must call shellEntered.set(true) (see shell.entry.tsx hook-connect), or the desktop stays on First run with no sidebar.

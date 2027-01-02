---
id: 01MB8FTYCRTHMG2BHVCD0KGS8V
kind: fact
title: 'Dogfood on the real host: run the app from a git-archive HEAD snapshot outside the checkout'
about:
- design/previews/**
links: []
supersedes: []
by:
  agent: a41
  task: dogfood-ux
  branch: main
created: 2027-01-01T11:23:22Z
---

Other workers' WIP in app/src can break nsh run (Build failed: missing export). git archive HEAD app bridge | tar -x into ~/.cache/<name>, then nsh run there with XDG_DATA_HOME=<scratch>. A cold build is ~2 min and a few GB on /home. Delete the folder after.

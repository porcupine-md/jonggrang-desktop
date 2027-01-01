---
id: 01MB94RZV6X6AYEKMBS9WR2WQ6
kind: decision
title: e2e-real teardown restores config per file and never reverts a changed stdio-machines.json
about:
- scripts/e2e-real/run.sh
links: []
supersedes: []
by:
  agent: a35
  task: e2e-lock
  branch: main
created: 2027-01-01T17:29:18Z
---

restore_cfg replaces rm -rf + cp -a: restore only files with sha != backup AND mtime after the run start; older-mtime diffs and stdio-machines.json are left and the backup kept (CFG_KEEP_BACKUP); new files are left. Report's Teardown lists each '- config:' decision.

---
id: 01MB90GH8EMMMJKTJYQDY0Q19H
kind: convention
title: 'App-side e2e evidence: side watcher on the Xvfb display, fast crop captures kept only when changed'
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-fix-2
  branch: main
created: 2027-01-01T16:14:47Z
---

f8/f11 check only host state/storage. To prove UI transitions (e.g. 'Stopping…' lasts under 1 s), run a watcher that finds the run's WORK dir (E2E_BASE) and its relaunch.env (DNUM), then loops `import -window root -crop WxH+X+Y -strip -define png:exclude-chunks=date,time` and keeps a frame only when its md5 changes. 0.5 s full shots miss 'Stopping…'. Also log jonggrang.lastOpened from storage.log lines [op,key,value].

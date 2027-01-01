---
id: 01MB8FTYCQTCE6TTCDCVEW56EF
kind: gotcha
title: App operator calls carry a stale session (v5w5shots); agent_interrupt fails with 'candi is not running'
about:
- bridge/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a41
  task: dogfood-ux
  branch: main
created: 2027-01-01T11:23:22Z
---

During the dogfood, every operator.call in the events log had session v5w5shots, an old stopped session, while the team ran in dogfood-w4. Calls with qualified pane ids (pane_keys, pane_read) worked, but agent_interrupt (Stop) failed. Check how the bridge picks its session and scope agent calls by the project's session.

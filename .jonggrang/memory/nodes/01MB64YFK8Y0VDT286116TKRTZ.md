---
id: 01MB64YFK8Y0VDT286116TKRTZ
kind: gotcha
title: Real host replies to empty lists with plain text ("no tasks", "no agents registered"), not []
about:
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a3
  task: real-host-e2e-2
  branch: main
created: 2026-12-31T13:34:35Z
---

The SDK's typed decoders fail on these with "protocol error: ... expected ident". Remote::task_list maps "no tasks" to []. Any new typed list call needs the same check (API_GAPS item 24).

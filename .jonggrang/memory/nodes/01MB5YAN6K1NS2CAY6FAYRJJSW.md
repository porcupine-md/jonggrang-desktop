---
id: 01MB5YAN6K1NS2CAY6FAYRJJSW
kind: gotcha
title: ctx.problems reports 'fully clipped' for nodes inserted in the same execute call
about:
- design/**
links: []
supersedes: []
by:
  agent: a5
  task: pencil-mobile
  branch: main
created: 2026-12-31T11:38:53Z
---

Right after Insert in one execute call, Get visitors flagged every new child 'fully clipped' though the screenshot was fine; re-running the check in the next call reported nothing. Verify clipping in a separate call.

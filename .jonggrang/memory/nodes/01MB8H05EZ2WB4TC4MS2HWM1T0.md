---
id: 01MB8H05EZ2WB4TC4MS2HWM1T0
kind: gotcha
title: 'checkPane could stick forever: a pane_read that never answers kept the pane in `checking`'
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:43:42Z
---

On a real host a screen read right after an answer took ~8 s and the next never returned; every recheck then hit checking.has(pane) and the stale trust card stayed. checkPane now races paneRead with readTimeoutMs (6 s). Also a re-read within answerGraceMs of an answer that shows the same box is ignored (Claude redraws slowly after trust).

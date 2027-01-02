---
id: 01MB8J2DV7MEHVES5F938RV0GE
kind: decision
title: Scrollback transcripts are read by agentModel (scrollbackPollMs, default tickMs), not store.watchPane
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a41
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:02:24Z
---

watchTranscript without agent_transcript uses watchScrollback: 400 lines first, then 100-line windows merged by mergeScrollback (anchored above the 8 volatile bottom lines; no overlap → full read). transcript() falls back to host.paneText when the model has no read yet.

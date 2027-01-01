---
id: 01MB8J7TC2MBG61KWT3CYE90MA
kind: gotcha
title: Scrollback transcripts are polled by agentModel (watchScrollback, 1 Hz deltas), not host.watchPane
about:
- app/src/store/agentModel.ts
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a39
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:05:21Z
---

watchTranscript without agent_transcript (or supported:false) uses the model's own scrollback signal; transcript() prefers it over host.paneText. Tests that count paneRead must tell these reads (pane, 400|100) from needs-input screen reads (third arg true). Tune with options.scrollbackPollMs.

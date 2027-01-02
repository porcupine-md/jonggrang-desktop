---
id: 01MB7TZRXHQHVPB56PR6192Q13
kind: gotcha
title: 'Effects over store views must key on ids, not objects: the views change every snapshot'
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:19:00Z
---

Reading props.task / view() in an effect re-runs it on every snapshot (Rail called diff() repeatedly). Key on id/status (or a computed of view()?.pane) and do the work in untracked(). watchTranscript must also re-run once the pane is known: the first snapshot can know the agent before its pane.

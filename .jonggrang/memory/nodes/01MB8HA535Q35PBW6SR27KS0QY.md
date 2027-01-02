---
id: 01MB8HA535Q35PBW6SR27KS0QY
kind: convention
title: 'Send paths: use sendOrHold (screens/agent/Recipient.tsx) so a not-ready agent holds the text in store.queuePrompt'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a39
  task: v6-never-silent
  branch: main
created: 2027-01-01T11:49:09Z
---

sendOrHold(store, agent, text, send) returns sent|delivered|queued|held. A trust dialog or the host's 'not ready' error holds the text in store.queuePrompt (it auto-sends once the agent is ready); other errors reject, and the caller shows errorText inline and keeps the draft.

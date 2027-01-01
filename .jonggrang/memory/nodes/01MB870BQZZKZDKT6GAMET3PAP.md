---
id: 01MB870BQZZKZDKT6GAMET3PAP
kind: gotcha
title: agent.state/agent.prompt/agent.transcript share the agent. prefix but are NOT ledger events in the bridge
about:
- bridge/src/events.rs
- app/src/store/**
links: []
supersedes: []
by:
  agent: a36
  task: sdk-050
  branch: main
created: 2027-01-01T08:49:02Z
---

events.rs decode_agent_event runs before the ledger branch and yields Event::AgentState/AgentPrompt/AgentTranscript (JSON type agent_state/agent_prompt/agent_transcript). agent.transcript has no delta, so as a ledger event it forced a team_status refetch on every transcript write. Patch the board with apply_agent_state; other agent.* kinds (agent.start...) stay Event::Ledger.

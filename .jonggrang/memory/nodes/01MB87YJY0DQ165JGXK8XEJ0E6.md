---
id: 01MB87YJY0DQ165JGXK8XEJ0E6
kind: decision
title: '0.50 host: AgentView state/needs-input come from team_status state, not the parsed screen'
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/**
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a36
  task: store-050
  branch: main
created: 2027-01-01T09:05:33Z
---

agentModel views: when agentFeatures().agent_state and agent.state is non-null, hostState decides working/blocked/failed and needs_input (needsInputOfHost maps answer_keys to options; parsed screen only lends labels/command). state null (no report yet) or 0.49: parsed screen as before. approve/answer hide the card via an `answered` map keyed by state_since until the next agent.state.

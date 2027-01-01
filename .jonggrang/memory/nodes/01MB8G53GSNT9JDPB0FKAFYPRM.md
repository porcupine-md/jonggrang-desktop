---
id: 01MB8G53GSNT9JDPB0FKAFYPRM
kind: gotcha
title: 'program_status ''blocked'' is stale after an answer: needs-you from it only without hostState and not answered'
about:
- app/src/store/agentModel.ts
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:28:55Z
---

agentStatesOf takes `answered`; markAnswered records every answer (-1 sentinel on non-needs_input hosts), cleared by agent.state or, on older hosts, pane program_status_changed. Otherwise the header stayed Needs you for minutes (F8).

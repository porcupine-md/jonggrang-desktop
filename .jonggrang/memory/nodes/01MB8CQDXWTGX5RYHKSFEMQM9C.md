---
id: 01MB8CQDXWTGX5RYHKSFEMQM9C
kind: convention
title: Store keys panes by qualified_id on 0.51 hosts; qualify bare ids before matching
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-051-sessions
  branch: main
created: 2027-01-01T10:29:01Z
---

refreshPanes rewrites pane.id to qualified_id. team_status agent.pane is still bare (it lives in the project's session): paneOfAgent(a, panes, root, session) qualifies it with host.paneSession(). Events/confirms from the own session carry bare ids: store.qualifyEvents / qid() qualify them with session(). Use scope.qualifyPane for new ids.

---
id: 01MB8GZ43JSQT40FVHPRFMEB82
kind: gotcha
title: Host agent_interrupt presses esc in the operator's own session (API_GAPS 48); bridge works around it on 0.51
about:
- bridge/src/agents.rs
- bridge/tests/real_interrupt.rs
- app/src/store/**
links: []
supersedes: []
by:
  agent: a41
  task: v6-session-scope
  branch: main
created: 2027-01-01T11:43:07Z
---

jg-mcp interrupt() calls pane_action with the bare pane and no project. From another session it either fails with 'candi is not running' (stopped own session) or silently hits the same-id pane of another team. Remote::interrupt_agent uses team_status + pane_keys{project} when a project is scoped and pane_sessions is true. Re-check with: JG_REAL_OWN=<session> JG_REAL_ROOTS=a,b cargo test --test real_interrupt -- --ignored --nocapture.

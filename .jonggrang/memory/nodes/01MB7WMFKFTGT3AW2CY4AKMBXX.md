---
id: 01MB7WMFKFTGT3AW2CY4AKMBXX
kind: fact
title: 'Query the local operator from a shell: `jonggrang mcp --operator` over stdio JSON-RPC'
about:
- bridge/src/screen.rs
- bridge/tests/fixtures/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-transcript-real
  branch: main
created: 2027-01-01T05:47:47Z
---

initialize, then tools/call e.g. pane_read {pane:'w5:p1', lines:200} (scrollback, read-only) or team_status {project: <abs path>} (required when several projects are in scope). pane_list spans every workspace/project. bridge/examples/screen_probe.rs runs the parsers over saved text (RAW=1 lists Raw items).

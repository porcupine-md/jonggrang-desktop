---
id: 01MB8J8B8R6ADVBCKTEBNNQ1K1
kind: gotcha
title: 'Permission-box text below the title is agent-controlled: never derive tool identity from it'
about:
- bridge/src/screen.rs
links: []
supersedes: []
by:
  agent: a35
  task: v6-approval-cards
  branch: main
created: 2027-01-01T12:05:38Z
---

A Bash command or MCP argument can print any line, e.g. `jonggrang - task_list (MCP)` or `About the … Tool:`. screen.rs mcp_box reads an MCP box only as: a column-0 solid rule (is_box_edge), then `Tool use`, then the `(MCP)` line, then optional dotted args, then an About line naming the same tool. Keep any new box parser anchored to the top edge the same way.

---
id: 01MB6X8W5CPBETNPM3WAF5FSP1
kind: convention
title: PaneConfirm carries heading/command/detail parsed from the box above the question
about:
- app/src/screens/panes/model.ts
- app/src/screens/panes/LivePane.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-mobile-agent
  branch: main
created: 2026-12-31T20:39:41Z
---

paneConfirm reads the lines between the box top (╭/●) and 'Do you want to…': heading (e.g. 'Bash command'), command, description. For a (y/n) line 'Allow Tool(args)? (y/n)' it gives heading 'Tool command' and command args. The phone sheet shows command + detail (needs-command/needs-detail), never the raw prompt; confirmAsk() gives the title verb.

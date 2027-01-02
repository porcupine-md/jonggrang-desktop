---
id: 01MB8G53GRG1S4T553NECGWKPN
kind: decision
title: A box parsed off the pane screen wins over the 0.50 host state; a plain question does not
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:28:55Z
---

views() keeps parsed when isScreenBox (permission, yes_no, trust, prompt, options>0) even if hostState is working/idle: Claude leaves the host at working while stacked prompts from parallel tool calls wait (v6 F4). Plain questions (no rows) stay host-reported because the screen can show an old message.

---
id: 01MB8J8B8SK10MADEWAAHRGW0S
kind: decision
title: Auto-answering a prompt requires the option label and the host tool to name the same tool
about:
- app/src/screens/agent/model.ts
- app/src/screens/inbox/autoAllow.ts
links: []
supersedes: []
by:
  agent: a35
  task: v6-approval-cards
  branch: main
created: 2027-01-01T12:05:38Z
---

jonggrangAllowKey (agent/model.ts) returns a key only when an option reads "don't ask again for jonggrang — <Tool> commands" for the same tool as the parsed command, and when needs_input.tool (where the host sends it, e.g. mcp__jonggrang__task_add) agrees. There is no fallback to Allow once. Real Claude 2.1.336 Bash boxes show option 2 as 'always allow access to <dir> from this project'.

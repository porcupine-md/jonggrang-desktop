---
id: 01MB86JDGTZSFZJ5A3E5CMQCAF
kind: convention
title: 'E2E against a real host: throwaway team in its own candi session, app switched to it'
about:
- design/previews/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: send-project-scope
  branch: main
created: 2027-01-01T08:41:25Z
---

jonggrang up --root <scratch> --lead claude:haiku --no-kickoff --no-files --no-git --no-interactive --session <name>. Run the app under Xvfb with an isolated XDG_DATA_HOME and switch This computer to that session on the Machine page. Read the pane with `jonggrang mcp --operator --session <name>` (JSON-RPC). Afterwards: jonggrang down --root <scratch> --yes, then jonggrang projects forget <scratch> (a leftover scratch project with a duplicate name breaks name scoping for the user). Setting JG_ROOT on a jonggrang command is blocked by the identity guard; use --root.

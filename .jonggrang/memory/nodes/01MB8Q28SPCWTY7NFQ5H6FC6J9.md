---
id: 01MB8Q28SPCWTY7NFQ5H6FC6J9
kind: gotcha
title: 'Real-host e2e: Claude Code refuses a bare `sleep N`, and runs date/mkdir/rm without asking even under `up --ask`'
about:
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-e2e
  branch: main
created: 2027-01-01T13:29:42Z
---

Keep an agent busy with python3 -c 'import time; time.sleep(N)' (allowed in the project settings). Force a permission prompt with a permissions.ask rule (Bash(rm:*)). Otherwise the queue, Stop and prompt flows pass or fail for the wrong reason.

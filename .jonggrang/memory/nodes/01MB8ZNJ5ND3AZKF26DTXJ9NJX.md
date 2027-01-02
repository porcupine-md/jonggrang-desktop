---
id: 01MB8ZNJ5ND3AZKF26DTXJ9NJX
kind: gotcha
title: 'After jonggrang down/up, an idle worker-1 with no task goes gone: agent_prompt fails ''no pane'''
about:
- scripts/e2e-real/robust.py
links: []
supersedes: []
by:
  agent: a35
  task: stable-soak-harness
  branch: main
created: 2027-01-01T16:00:03Z
---

In the 5-min --robust run, worker-1 was gone right after the team restart check, so the soak prompted only the lead. robust.py now restarts worker-1 (jonggrang agent restart) when a prompt fails with 'no pane'. That path was added after the run and has not been exercised yet.

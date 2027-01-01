---
id: 01MB8KNNR70YBV9JPZBHV9C2GD
kind: decision
title: 'Inbox rows key on rowKeyOf (agent@pane#command), not promptId: one prompt = one row across host/screen sources'
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a40
  task: v6-inbox-polish
  branch: main
created: 2027-01-01T12:30:24Z
---

The host's needs_input and the screen parse of one box differ in title/question/option labels, and the merge changes promptId mid-life; keying the held list on promptId left faded duplicate cards. Use rowKeyOf (attention.ts) for row identity; promptId stays for the answer-target check.

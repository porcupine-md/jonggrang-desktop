---
id: 01MB8PM216XSQHYV373EBTT1P0
kind: fact
title: 'fake_operator.py v052 mode: caps, concurrent calls, events/subscribe push, pane/subscribe, state tool'
about:
- bridge/tests/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-052
  branch: main
created: 2027-01-01T13:21:56Z
---

The state tool returns {cancelled, unsubscribed} to check notifications/cancelled and unsubscribe. Pane 'early' sends its snapshot before the subscribe reply, to test that frames arriving before registration are buffered.

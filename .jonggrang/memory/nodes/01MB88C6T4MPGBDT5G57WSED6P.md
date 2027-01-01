---
id: 01MB88C6T4MPGBDT5G57WSED6P
kind: gotcha
title: onLayout gives e.bounds.size.width; KeyEvent has no preventDefault and keys bubble
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a35
  task: c3-transcript-rail
  branch: main
created: 2027-01-01T09:12:59Z
---

The approval card handles only digits: esc bubbles to AgentPanel, which already denies.

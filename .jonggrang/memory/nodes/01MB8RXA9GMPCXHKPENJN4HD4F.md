---
id: 01MB8RXA9GMPCXHKPENJN4HD4F
kind: gotcha
title: 'Each without key rebuilds rows on every re-derive: a click spanning the rebuild is lost'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-fix-2
  branch: main
created: 2027-01-01T14:01:57Z
---

Each keys by item identity by default. Button lists derived from a prompt (answerButtons) are new objects on every re-derive, so a press on the old node with release on the new one does nothing. Key clickable rows by a stable value (answerRowKey).

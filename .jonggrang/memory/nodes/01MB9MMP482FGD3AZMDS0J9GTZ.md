---
id: 01MB9MMP482FGD3AZMDS0J9GTZ
kind: convention
title: 'Conversation scroll: scrollToEnd once per agent, then only while atScrollEnd'
about:
- app/src/screens/agent/Transcript.tsx
- app/src/screens/agent/model.ts
links: []
supersedes: []
by:
  agent: a35
  task: lead-page-harness
  branch: main
created: 2027-01-01T22:06:34Z
---

TranscriptList tracks onScroll with atScrollEnd (model.ts, STICK_SLACK 24 pt). leadpage.test.tsx checks that a new item doesn't pull the view down while the user is scrolled up.

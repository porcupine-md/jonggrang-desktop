---
id: 01MB6VPDK6CFXCNSZ4PEQY7AVJ
kind: gotcha
title: 'Phone pane tests open on the fixture''s (y/n) confirm: the needs-you sheet auto-opens and must be answered first'
about:
- app/src/screens/panes/panes.test.tsx
- app/src/screens/panes/harness.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3-panes
  branch: main
created: 2026-12-31T20:12:08Z
---

panes harness text ends in '(y/n)', so LivePane's CardSheet is open at mount and covers the key capsule. Use the answerSheet helper in panes.test.tsx (press needs-yes) before pressing other controls.

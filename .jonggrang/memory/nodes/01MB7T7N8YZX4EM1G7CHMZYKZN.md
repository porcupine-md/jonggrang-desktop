---
id: 01MB7T7N8YZX4EM1G7CHMZYKZN
kind: gotcha
title: 'nsh tests: read an Input''s text with app.value(sel), not app.texts'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a32
  task: v4-kanban
  branch: main
created: 2027-01-01T05:05:50Z
---

app.texts on an Input returns nothing, so `texts(...).join('') === ''` always passes. Use app.value(selector) (string | null).

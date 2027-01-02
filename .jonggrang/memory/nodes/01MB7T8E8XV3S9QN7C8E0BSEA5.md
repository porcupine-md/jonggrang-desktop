---
id: 01MB7T8E8XV3S9QN7C8E0BSEA5
kind: gotcha
title: 'nsh tests: a scrim covers helper buttons in the entry; keymap.bind in a component works with app.keyboard.press'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-task-drawer
  branch: main
created: 2027-01-01T05:06:15Z
---

app.press on a view under an absolute overlay fails ('is covered … reaches id:drawer-scrim'). Expose test state via a reactive Text updated by setInterval instead of a press-to-refresh button. keymap.bind('escape'|'mod+enter'|'mod+shift+r'|'c' {when:'notEditing'}) made during render is removed with the component and fires from app.keyboard.press in headless tests.

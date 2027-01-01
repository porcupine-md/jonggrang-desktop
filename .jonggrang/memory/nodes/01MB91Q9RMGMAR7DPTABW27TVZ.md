---
id: 01MB91Q9RMGMAR7DPTABW27TVZ
kind: convention
title: Card-level keys use keymap.bind(when:'notEditing') while the panel is focused, not onKeyDown
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:35:57Z
---

A focusable View without onPress never gets keyboard focus in nsh, so onKeyDown on it never fires. ApprovalCard binds 1-9/escape at window level while props.active (panel focused); the composer keeps digits because it is editing. Tests: app.keyboard.press('1').

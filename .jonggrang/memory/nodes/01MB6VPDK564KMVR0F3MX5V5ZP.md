---
id: 01MB6VPDK564KMVR0F3MX5V5ZP
kind: convention
title: 'Pane confirms come from model.paneConfirm: (y/n) line or Claude numbered menu; answer via c.answer(true|false|''always'')'
about:
- app/src/screens/panes/**
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a18
  task: v3-panes
  branch: main
created: 2026-12-31T20:12:08Z
---

y/n → keys y/n. Claude menu ('Do you want to …?' + '1. Yes / 2. Yes, and don't ask again … / 3. No …') → yes=digit, no=esc, always=digit with label 'Always allow <cmd>'. UI shows Always allow only when the menu offers it.

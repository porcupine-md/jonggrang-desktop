---
id: 01MB5Z5Z868HRDPTNJT5X9KT3J
kind: decision
title: Platform shortcuts are bound only as application-menu item shortcuts (src/shell/menu.ts)
about:
- app/src/shell/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a5
  task: app-shell-v2
  branch: main
created: 2026-12-31T11:53:49Z
---

Menu.setApplicationMenu in an effect; Linux shows the same tree via Menu.popup from the toolbar ☰. Headless tests drive them with app.keyboard.press('mod+k') / 'ctrl+alt+i'. Add new shortcuts to SHORTCUTS + buildMenu, not keymap.bind.

---
id: 01MB9405EZ6XAMWQNFZ74NQP4Z
kind: decision
title: Desktop Settings is the Machines page (theme section); Ctrl+, palette, ≡ and the footer open it
about:
- app/src/shell/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a35
  task: bb-shell
  branch: main
created: 2027-01-01T17:15:44Z
---

menu.ts settingsItem (MenuCommands.settings) is the single entry; the palette shows it because menu items join the palette. keyFallbacks also binds Ctrl+, on Linux because the accelerator never fired under Xvfb. In nsh tests Menu.popup stays open: assert with app.menu() and app.chooseMenuItem('File > Settings…').

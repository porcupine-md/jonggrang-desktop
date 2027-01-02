---
id: 01MB8BW0KCSM6R2WFR6Q1DN183
kind: gotcha
title: 'nsh GTK host: menu accelerators with Shift+punctuation/digit (ctrl+shift+/) never fire on Linux; keymap.bind does'
about:
- app/src/shell/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a35
  task: v5-keys-stale
  branch: main
created: 2027-01-01T10:14:03Z
---

Verified under Xvfb with xdotool: menu items for ctrl+shift+/ never chose, ctrl+/, ctrl+\ and ctrl+k did; keymap.bind caught all. X11 reports Shift+/ as keysym 'question'. shell/menu.ts keyFallbacks() adds keymap bindings for such menu shortcuts automatically (needsKeyFallback); keep new shortcuts in SHORTCUTS + buildMenu and they are covered.

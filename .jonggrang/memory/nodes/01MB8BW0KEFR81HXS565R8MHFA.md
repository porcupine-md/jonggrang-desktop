---
id: 01MB8BW0KEFR81HXS565R8MHFA
kind: fact
title: 'Key probe under Xvfb: a throwaway *.entry.tsx logging console.log from menu/keymap handlers, then xdotool key'
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a35
  task: v5-keys-stale
  branch: main
created: 2027-01-01T10:14:03Z
---

Xvfb :N, DISPLAY=:N GDK_BACKEND=x11 nsh run probe.entry.tsx --port N (log to a file), click the window once, xdotool key ctrl+shift+slash / ctrl+backslash; grep the log. When a keymap binding and a menu item share a keystroke, only the binding fires.

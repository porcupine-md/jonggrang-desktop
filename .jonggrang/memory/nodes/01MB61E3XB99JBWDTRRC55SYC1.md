---
id: 01MB61E3XB99JBWDTRRC55SYC1
kind: gotcha
title: 'Screenshot the main window under Xvfb with a temp entry: nsh run <entry> --port N + xdotool + import'
about:
- app/**
links: []
supersedes: []
by:
  agent: a5
  task: theme-dark
  branch: main
created: 2026-12-31T12:33:13Z
---

xvfb-run -a -s '-screen 0 1280x800x24', then GDK_BACKEND=x11 nsh run src/x/preview.entry.tsx --port 89xx &, wait for `xdotool search --name Jonggrang`, sleep ~6s, then `import -window root out.png`. Window takes defaultSize (not size). Use your own port so you don't replace another agent's dev session.

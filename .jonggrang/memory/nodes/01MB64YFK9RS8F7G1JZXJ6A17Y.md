---
id: 01MB64YFK9RS8F7G1JZXJ6A17Y
kind: fact
title: 'Real-app e2e under Xvfb: console.log shows in `nsh run` stdout; xdotool windowsize works with no WM'
about:
- app/**
- design/previews/app/**
links: []
supersedes: []
by:
  agent: a3
  task: real-host-e2e-2
  branch: main
created: 2026-12-31T13:34:35Z
---

Xvfb :99 -screen 0 1440x900x24, then DISPLAY=:99 GDK_BACKEND=x11 nsh run in app/. The window opens at 1280x800; `xdotool windowsize <id> 1440 900` (or 390 844 for the phone layout) resizes it. For a 390x844 shot use `import -window root -crop 390x844+0+0 +repage`. The saved machine jg-uji connects from the Machines screen (Connect, then Open).

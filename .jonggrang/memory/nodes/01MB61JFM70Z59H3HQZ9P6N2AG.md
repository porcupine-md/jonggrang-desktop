---
id: 01MB61JFM70Z59H3HQZ9P6N2AG
kind: fact
title: 'Xvfb run recipe: pick the visible Jonggrang X window (xdotool search --onlyvisible), the first match is a 1x1 helper'
about:
- app/**
links: []
supersedes: []
by:
  agent: a4
  task: fix-responsive
  branch: main
created: 2026-12-31T12:35:36Z
---

JG_MOCK=1 GDK_BACKEND=x11 xvfb-run -a -s '-screen 0 1600x1000x24' with nsh run in the background; xdotool search --name Jonggrang returns a 1x1 window first; windowsize on it does nothing. No WM is installed, so size hints are not enforced.

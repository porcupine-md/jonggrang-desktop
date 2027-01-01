---
id: 01MB8S5A5Y6VZCZT2TAX8ZVBXP
kind: fact
title: 'Manual real-host bug bash harness: reuse run.sh''s setup, drive with xdotool, shoot with import'
about:
- design/stable/**
links: []
supersedes: []
by:
  agent: a35
  task: stable-bugbash
  branch: main
created: 2027-01-01T14:06:19Z
---

Copy the setup part of scripts/e2e-real/run.sh (cfg backup + sha256, throwaway project, up --ask, reviewer with no pane, Xvfb, nsh run with XDG_DATA_HOME isolated) into a script that leaves everything running. Drive with xdotool (key/click/type). Shoot with `import -window root -crop 1280x800+0+0`, and crop regions to save context. Tear down with jonggrang down, projects forget, then restore the cfg folder and `sha256sum -c`. The dev server's 'Update ready · Reload' pill covers the toolbar center whenever another agent edits app/.

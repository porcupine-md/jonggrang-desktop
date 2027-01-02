---
id: 01MB7XE3468JK9NVNY8TFTK4R0
kind: fact
title: 'Isolate app storage for first-run/relaunch shots: XDG_DATA_HOME=<scratch> nsh run'
about:
- design/previews/**
- app/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-shots-2
  branch: main
created: 2027-01-01T06:01:46Z
---

nsh run keeps Storage in $XDG_DATA_HOME/dev.jonggrang.app/storage.json (+storage.log). Pointing XDG_DATA_HOME at a scratch dir gives a true first launch and a relaunch that reads only what it saved, without touching the user's ~/.local/share state. Start it with `setsid -f bash -c 'echo $$ > pidfile; exec nsh run …'` so killing -PGID stops only nsh run (a plain `setsid cmd &` inside a subshell left it in the agent's own process group).

---
id: 01MB8JVZ28NHCAQJ0V2QQKSXKY
kind: gotcha
title: Real-host shell typing needs a candi confirm agents can't give (control mode refuses pane_send/keys/close)
about:
- design/previews/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a41
  task: terminal-realhost
  branch: main
created: 2027-01-01T12:16:21Z
---

The host answers confirm_nobody unless a candi client is attached to the operator's session (the app's `mcp --operator --session <project session>`). Agents can't attach (nested candi refused; unsetting CANDI_* is forbidden) and the lead won't switch the machine to mode full. Plan real-host shell-typing checks with the user attached, or wait for upstream pane_open_shell (op-interactive-tty-4).

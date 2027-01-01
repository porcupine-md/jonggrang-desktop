---
id: 01MB8GCE78AZQFYSP25VBFRPMZ
kind: fact
title: '0.51 control mode: pane_send/pane_keys to a shell pane need a candi confirm'
about:
- app/src/screens/panes/**
- bridge/API_GAPS.txt
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:32:55Z
---

With nobody attached to the operator's session it is denied at once (confirm_nobody, raw text 'nobody attached to confirm'). Agents can't attach candi (nested candi disabled, env -i blocked), so shell typing can't be checked end to end by an agent. The app shows a banner (typingRefusal). API_GAPS 47.

---
id: 01MB6HYRKQG23A0XEKF5YPZRB0
kind: fact
title: home/end/delete/pageup/pagedown are not 0.48 pane_keys names; parseTerminalData sends them as raw text
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a13
  task: pane-ansi-stream
  branch: main
created: 2026-12-31T17:21:55Z
---

bridge/src/tools.rs KEY_NAMES lacks them; the controller passes store.isValidKey to parseTerminalData so unnamed keys go via pane_send as their escape sequence. KeyBar keys are DEFAULT_KEYBAR filtered by key_names.

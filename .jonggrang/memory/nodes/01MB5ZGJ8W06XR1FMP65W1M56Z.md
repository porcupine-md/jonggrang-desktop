---
id: 01MB5ZGJ8W06XR1FMP65W1M56Z
kind: fact
title: 'Terminal onData → pane actions: parseTerminalData in src/screens/panes/model.ts'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a8
  task: screen-panes-v2
  branch: main
created: 2026-12-31T11:59:36Z
---

Return → enter, Esc, arrows, Tab, Backspace and ctrl+<letter> become pane_keys names (the SDK takes e.g. 'ctrl+c', 'up'). Bracketed pastes and plain characters become text. The KeyBar's onKey strings ('esc', 'ctrl+up') are already valid pane_keys names.

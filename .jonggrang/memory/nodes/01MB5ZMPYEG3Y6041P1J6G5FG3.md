---
id: 01MB5ZMPYEG3Y6041P1J6G5FG3
kind: convention
title: 'panes: destructive pane actions go through panes/ConfirmDialog (stopSpec builds the stop copy)'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a8
  task: screen-panes-v2
  branch: main
created: 2026-12-31T12:01:52Z
---

controller.stop() and prompt() reject on host errors (no swallowing); callers show the error, either in the ConfirmDialog or inline in the composer (composer-error / compose-error). The MockBackend.failures[method] entry plus the ctl-fail-prompt control in panes.entry.tsx simulate a refusal in tests.

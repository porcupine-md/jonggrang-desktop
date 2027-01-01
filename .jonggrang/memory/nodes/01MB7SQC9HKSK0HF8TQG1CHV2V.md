---
id: 01MB7SQC9HKSK0HF8TQG1CHV2V
kind: gotcha
title: The store reads each agent pane's screen once per snapshot (paneRead(pane, undefined, true))
about:
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-store
  branch: main
created: 2027-01-01T04:56:56Z
---

The needs-input check adds paneRead calls with screen=true after every snapshot, after each debounced output burst, and every recheckMs for panes that have a prompt. Tests that assert on call logs must ignore ',true]' screen reads. MockBackend.outputEvents (on in v4()) makes appendPane emit pane.output.

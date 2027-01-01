---
id: 01MB7S5XK9X3QK1CZ4SB0FXNAT
kind: fact
title: gate_log (0.49) errors 'no gate log for task X' if the gate never ran; task_get has no commit/gate fields
about:
- app/src/**
- bridge/**
links: []
supersedes: []
by:
  agent: a30
  task: sdk-049
  branch: main
created: 2027-01-01T04:47:24Z
---

Use Remote::gate_log / native gateLog for the Gate log tab and show the error as 'no log'. A task's commit is only in review_list approvals and board-update text (API_GAPS 36).

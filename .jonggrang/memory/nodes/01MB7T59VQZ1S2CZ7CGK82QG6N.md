---
id: 01MB7T59VQZ1S2CZ7CGK82QG6N
kind: convention
title: Inbox item testIDs are inbox-item-<attention id, ':' as '-'> plus suffixes -verb/-pill/-key-<hint>/-reply/-send
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-inbox
  branch: main
created: 2027-01-01T05:04:33Z
---

e.g. inbox-item-permission-worker-1-key-esc, inbox-item-failed-billing-send; also -task, -open, -approve, -retry, -log. itemTestId() in screens/inbox builds the base id. Answering a question uses store.typeToPane (store.prompt would queue while needs-input holds).

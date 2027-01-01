---
id: 01MB7T59VN7DBKVRF26PV41WNE
kind: decision
title: Inbox opens the task drawer through setInboxTaskOpener(fn); the shell wires it to openTaskDrawer
about:
- app/src/screens/inbox/**
- app/src/shell/**
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-inbox
  branch: main
created: 2027-01-01T05:04:33Z
---

screens/inbox/Inbox.tsx keeps a module-level opener (id, {tab}) used by Open review (tab changes), failed gates (tab gate) and ⏎. Unset it falls back to store.openTask(id). This keeps inbox free of a compile dependency on screens/drawer.

---
id: 01MB6HW7N6PM1BNZD6VB3PYG5Z
kind: convention
title: Session create/rename/kill dialogs live in machines/sessions.ts
about:
- app/src/screens/machines/**
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a12
  task: machines-host-ui
  branch: main
created: 2026-12-31T17:20:32Z
---

createSessionSpec/renameSessionSpec/killSessionSpec return ConfirmSpecs that reload sessions on success; canManageSessions(store) gates them (online, canAct, supports session_create). Both the machine page and overlays/SessionsSwitcher import them from ../machines.

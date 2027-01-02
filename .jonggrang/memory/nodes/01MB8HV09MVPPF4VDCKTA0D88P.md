---
id: 01MB8HV09MVPPF4VDCKTA0D88P
kind: convention
title: Board trust banner lives in screens/board/trust.tsx; failed Trust all goes to store.lastError (shell toast)
about:
- app/src/screens/board/**
links: []
supersedes: []
by:
  agent: a42
  task: v6-trust-banner
  branch: main
created: 2027-01-01T11:58:21Z
---

BoardTrustBanner is mounted in Kanban (both views) and the phone BoardListScreen. Board test entries expose store.lastError as id:last-error (entryKit) to assert toasts without the shell.

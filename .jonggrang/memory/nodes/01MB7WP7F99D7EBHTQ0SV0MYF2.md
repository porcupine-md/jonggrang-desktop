---
id: 01MB7WP7F99D7EBHTQ0SV0MYF2
kind: convention
title: 'Seed persisted state in shell tests with open(ENTRY, {storage: {[LAST_OPENED_KEY]: ...}})'
about:
- app/src/shell/*.test.tsx
links: []
supersedes: []
by:
  agent: a30
  task: v4-firstrun-polish
  branch: main
created: 2027-01-01T05:48:44Z
---

Each nsh test open() starts with fresh storage. Relaunch tests seed jonggrang.lastOpened this way; app.storage() reads it back. Tests that open without it still land on First run.

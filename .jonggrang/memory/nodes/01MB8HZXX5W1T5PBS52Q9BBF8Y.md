---
id: 01MB8HZXX5W1T5PBS52Q9BBF8Y
kind: convention
title: Palette entries with searchOnly show only once the query has words
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a39
  task: v6-palette-diff
  branch: main
created: 2027-01-01T12:01:02Z
---

Per-agent rows (Message <agent>, Stop <agent>) set searchOnly so the idle and '>' lists keep views and menu commands in view (the native list is virtualized: rows below the fold aren't 'shown' in tests). Tests that press a low command must type a word first.

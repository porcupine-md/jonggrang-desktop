---
id: 01MB6WK3E4ERATW0Y8PEWTESCE
kind: decision
title: 'The expanded Inbox card shows only Yes / No / Open pane: no hover actions, no model meta'
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a19
  task: v3fix-inbox
  branch: main
created: 2026-12-31T20:27:48Z
---

REPORT.md 10: the selected/hover actions squeezed the title. Line 2 of the expanded row is waitLabel() ('waiting 1m') and the pane's detail sits in the question box (tests read -question-text, not -detail, for the expanded row). Esc / Mark unread stay in the context menu.

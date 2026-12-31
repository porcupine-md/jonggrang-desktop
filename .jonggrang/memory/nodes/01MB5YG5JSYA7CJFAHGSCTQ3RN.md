---
id: 01MB5YG5JSYA7CJFAHGSCTQ3RN
kind: convention
title: UI kit colours go through Tone maps in app/src/ui/tokens.ts; status tables per surface (chrome/tab/board/task)
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a4
  task: ui-kit
  branch: main
created: 2026-12-31T11:41:54Z
---

Use TONE_TEXT/TONE_BG/TONE_TINT and CHROME_STATUS (working=yellow/status-warn), TAB_STATUS, BOARD_STATUS (working=info), TASK_STATUS, CONNECTION_STATUS instead of new class strings. TEXT_SIZE gives the tokens.md §4 scale (text-[11px] etc.; arbitrary classes work without warnings).

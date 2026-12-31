---
id: 01MB656AWDBMY7AYC7894S11NW
kind: gotcha
title: Inbox preview uses previewLine() which skips Claude Code/codex/pi chrome; extend CHROME_RES for new harness chrome
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a11
  task: inbox-preview-status
  branch: main
created: 2026-12-31T13:38:52Z
---

inbox/model.ts previewLine: last ●/•/◆ bullet or question line in the bottom 60 lines, else last non-chrome line. Yes/No buttons key off row.detail ending in (y/n), so chrome filtering must keep such lines.

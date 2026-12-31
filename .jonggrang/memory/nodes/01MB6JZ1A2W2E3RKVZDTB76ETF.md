---
id: 01MB6JZ1A2W2E3RKVZDTB76ETF
kind: decision
title: store.lastError is shown app-wide by ErrorToasts (shell/Toasts.tsx); screens must not render it themselves
about:
- app/src/shell/**
- app/src/screens/**
links: []
supersedes:
- 01MB6JNW41V0KNV4KK42628A45
by:
  agent: a15
  task: shell-error-toast
  branch: main
created: 2026-12-31T17:39:33Z
---

Screens just let store actions reject (act() sets lastError). ErrorToasts dedupes by errorText(), and dismiss (manual or 8s timeout) calls store.clearError() if lastError still maps to that text. Supersedes the board-only rendering.

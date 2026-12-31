---
id: 01MB61E3X9QED3YH4CKAFHDS1G
kind: convention
title: 'Appearance: call initTheme() from src/settings at startup; never call setColorScheme directly in app code'
about:
- app/App.tsx
- app/src/settings/**
- app/src/shell/**
- app/nsh.json
links: []
supersedes: []
by:
  agent: a5
  task: theme-dark
  branch: main
created: 2026-12-31T12:33:13Z
---

src/settings/theme.ts owns the Dark/Light/System choice (default dark, NSH Storage key 'jonggrang.theme'). initTheme() is idempotent. It applies dark synchronously, then the stored value. A user pick made while that read is pending wins. setThemeChoice(c) applies and persists. <ThemeSetting/> is the settings row (testIDs theme-setting-choice-{dark,light,system}). Tests: open(..., {storage: {'jonggrang.theme': 'light'}}).

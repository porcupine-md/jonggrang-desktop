---
id: 01MB5YG5JTQSRXTM7ZQMRKD7MG
kind: gotcha
title: 'NSH: Text has no numberOfLines (use line-clamp-1); base Button lacks onLongPress; If uses `else`'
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

For long press use View with onLongPress and role=button. ToastStack.placement takes camelCase anchors (bottomRight). Command item `shortcut` must be one bindable keystroke ('ctrl+b 3' warns); show display-only hints via renderItem. JSX type: `import type { JSX } from "nsh"`.

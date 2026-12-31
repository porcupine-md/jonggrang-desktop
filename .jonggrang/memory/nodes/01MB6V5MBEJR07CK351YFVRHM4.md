---
id: 01MB6V5MBEJR07CK351YFVRHM4
kind: decision
title: 'theme.json v3: neutral shadcn roles + v3 token names; catppuccin only on ANSI tokens'
about:
- app/theme.json
- app/src/**
- app/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a17
  task: v3-foundation
  branch: main
created: 2026-12-31T20:02:58Z
---

Use bg-background/bg-surface/bg-raised, border-hairline, text-strong/text-foreground/text-muted-foreground/text-faint, bg-tone-blue/amber/red(-bg), text-on-tone. Tokens ok/info/warn/err/review/agent-name keep catppuccin values because screens/panes/vt.ts ANSI_TOKENS reads them — don't use them for chrome. Window bg is now #121316 dark / #f6f6f7 light (tests asserting bg hex must use these). Red is only for failed/errors/count badges; attention is amber.

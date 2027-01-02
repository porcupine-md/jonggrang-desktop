---
id: 01MB61E3XA3FVJY1HJJF7NNNGS
kind: decision
title: 'Light muted-foreground is latte overlay2 #7c7f93, not overlay0 (#9ca0b0 was ~2:1 on the sidebar)'
about:
- app/theme.json
- app/src/ui/**
- app/src/shell/**
- docs/design/tokens.md
links: []
supersedes: []
by:
  agent: a5
  task: theme-dark
  branch: main
created: 2026-12-31T12:33:13Z
---

theme.json light muted-foreground and idle = #7c7f93 (about 3:1 on the sidebar, 3.5:1 on card). Dark is unchanged. For text that must read well in light (tab labels, segment labels) prefer text-subtext, or 'text-subtext dark:text-muted-foreground' to keep candi parity in dark.

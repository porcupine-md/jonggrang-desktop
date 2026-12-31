---
id: 01MB6Y8T7BM8VMZYAAMTBRGD1S
kind: decision
title: ANSI normal red/green/yellow/blue/cyan map to v3 tone-* tokens; bright colours keep the Catppuccin pastels
about:
- app/src/screens/panes/vt.ts
- app/theme.json
links: []
supersedes: []
by:
  agent: a17
  task: v3fix2-terminal
  branch: main
created: 2026-12-31T20:57:08Z
---

The pastel ok (#a6e3a1) read as untinted white for diff '+' lines on the dark surface. The v3 mockups use tone-green/tone-red/tone-amber. See vt.ts ANSI_TOKENS.

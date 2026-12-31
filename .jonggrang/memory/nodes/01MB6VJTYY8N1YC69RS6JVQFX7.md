---
id: 01MB6VJTYY8N1YC69RS6JVQFX7
kind: gotcha
title: Kit CardSheet.detents is typed number[] but nsh Sheet wants {fraction}/'large'
about:
- app/src/ui/Kit.tsx
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a17
  task: v3-board-rest
  branch: main
created: 2026-12-31T20:10:10Z
---

Passing [0.6, 1] warns 'Sheet.detents: expected medium, large, {height} or {fraction}' and the sheet never opens in tests. Pass detents={[{ fraction: 0.6 }, "large"] as any} until src/ui fixes the CardSheet type.

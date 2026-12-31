---
id: 01MB6WRHD6B1R99TDFJC11SDMT
kind: convention
title: 'Harness avatars: HarnessIcon (tinted, sizes 16/20/28, name fallback), never ''·'''
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a20
  task: v3fix-icons-avatars
  branch: main
created: 2026-12-31T20:30:46Z
---

HarnessIcon({harness, name?, size?}) is a tinted square: claude = harness-claude on harness-claude-bg, pi = slate harness-pi(-bg) with π, codex = green X, any other harness = its first letter on a stable blue/teal/amber/green tint; with no harness it shows the name's first letter on raised. harnessLetter() returns upper case. harnessColors() gives the classes.

---
id: 01MB5XQK3BM5K5SDQ0ETACXB1P
kind: convention
title: Theme tokens live in app/theme.json (shadcn cssVars light/dark); add colors there, not nsh.json tailwind
about:
- app/**
links: []
supersedes: []
by:
  agent: a5
  task: nsh-scaffold
  branch: main
created: 2026-12-31T11:28:29Z
---

Every key in cssVars.light/dark becomes a token + Tailwind color (bg-working, text-err). nsh.json tailwind.colors cannot vary by appearance. Available extras: crust mantle base surface0 surface1 ok info warn err review, status working blocked done idle waiting. Unknown classes are only a build WARNING: check `nsh build` output.

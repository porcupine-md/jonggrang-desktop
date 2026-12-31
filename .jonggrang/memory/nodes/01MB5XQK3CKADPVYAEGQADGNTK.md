---
id: 01MB5XQK3CKADPVYAEGQADGNTK
kind: gotcha
title: 'nsh/mobile TabBar renders nothing on desktop/web; responsive md: classes follow window width'
about:
- app/App.tsx
- app/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a5
  task: nsh-scaffold
  branch: main
created: 2026-12-31T11:28:29Z
---

The shell uses `hidden md:flex` / `flex md:hidden` (md=768pt window width) and a hand-rolled bottom Tabs row. Tests use open(..., {width:1200}) for desktop layout; default viewport is a 390x844 phone.

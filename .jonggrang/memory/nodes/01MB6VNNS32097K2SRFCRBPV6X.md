---
id: 01MB6VNNS32097K2SRFCRBPV6X
kind: decision
title: 'v3 shell: Mobile tabs are only inbox|machines; board/files/memory push onto the current stack'
about:
- app/src/shell/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a19
  task: v3-shell
  branch: main
created: 2026-12-31T20:11:43Z
---

MobileTab = 'inbox' | 'machines'. TAB_OF maps inbox/activity→inbox and machines→machines; any other view pushes on the current tab. Screens open Board/Files from a project via shell.open. The bottombar testID is the floating pill (absolute bottom-4), and content gets pb-20 so it is not covered.

---
id: 01MB5ZANNK3VFQZ82ZD6JFJYH3
kind: gotcha
title: 'Pencil execute: globals persist between calls but functions assigned as globals do not'
about:
- design/**
links: []
supersedes: []
by:
  agent: a3
  task: pencil-desk-a
  branch: main
created: 2026-12-31T11:56:23Z
---

Node ids saved as globals (w01=Insert(...)) carry over to the next execute call, but helper arrow functions (F=..., T=...) come back as 'not defined'. Re-declare the helpers at the top of every call (with const).

---
id: 01MB7TZRXKV13JP516TWR6NY2Z
kind: gotcha
title: nsh app.texts on a container of buttons returns one joined string
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:19:00Z
---

app.texts("id:composer-picker") gave 'src/NOTES.txtpackage.jsonREADME.md' as a single entry. Press a known id (id:composer-pick-package.json) rather than deriving ids from texts.

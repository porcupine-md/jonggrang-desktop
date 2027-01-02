---
id: 01MB7S48JT3WXYVXFA6576Z81B
kind: gotcha
title: Root-level onKeyDown Enter handlers must skip while an embedded form (SshSetup, Pairing) is shown
about:
- app/src/screens/firstrun/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-first-run
  branch: main
created: 2027-01-01T04:46:30Z
---

FirstRun's Enter = Open app; without the guard, Enter in the ssh form opened the previous host. nsh tests have no key API, so such guards can't be tested; check enabled state with app.enabled(sel) instead of pressing disabled buttons.

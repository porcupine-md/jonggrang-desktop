---
id: 01MB88C6T0A9HP5KMBWND8ZAHC
kind: gotcha
title: nsh test <dir> exits 1 when the dir has no committed *.test.tsx; the isolated gate needs one at HEAD
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: c3-transcript-rail
  branch: main
created: 2027-01-01T09:12:59Z
---

C3 added src/screens/agent/transcript.test.tsx so `nsh test src/screens/agent` passes in the isolated gate.

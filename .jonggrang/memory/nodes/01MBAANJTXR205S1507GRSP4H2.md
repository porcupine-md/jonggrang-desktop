---
id: 01MBAANJTXR205S1507GRSP4H2
kind: convention
title: '0.54 startup failures are `[startup] <code>: <message> (hint: <hint>)` stdio errors'
about:
- bridge/src/stdio.rs
- app/src/ui/errors.ts
- app/src/screens/firstrun/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-054
  branch: main
created: 2027-01-02T04:31:32Z
---

bridge stdio.rs startup_reason parses the operator's {"jonggrang_error"} stderr line before classify_exit's text matching; VersionMismatch for code version, else Refused. app ui/errors.ts stdioError code `startup` exposes .startup (the host code); firstrun model jgFix picks install / attach commands from it.

---
id: 01MB8H23VSKA3FWXCP0XYCZNF1
kind: convention
title: 'Measure UI perf headless: an nsh entry with a mock churn timer + 50 ms lag timer, stats published via a Text node'
about:
- app/src/screens/**
- design/v6-PERF.md
links: []
supersedes: []
by:
  agent: a42
  task: perf-palette
  branch: main
created: 2027-01-01T11:44:45Z
---

palette.perf.entry.tsx/test.tsx in overlays is the template: build the board in MockBackend data before connect, churn with mock.taskAdd/setAgentStatus on a 100 ms interval, time a 50 ms setInterval for lag, publish JSON stats to a Text every 500 ms (buttons end up under overlay scrims and can't be pressed). Reproduced the 1.3 s palette freeze on the parent commit, so it is a faithful proxy for JS-side stalls.

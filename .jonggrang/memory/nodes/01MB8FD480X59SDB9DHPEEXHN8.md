---
id: 01MB8FD480X59SDB9DHPEEXHN8
kind: gotcha
title: 'nsh test: a failing waitUntil shows the screen of that moment; the failing step may be later than it looks'
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:15:49Z
---

In terminal.test the log text on screen only updates on the calls button, so the failure looked like 'leave didn't work'; it was a later waitUntil (Esc Esc). Add console.log timestamps in the test and the app (nsh test prints them) before assuming which step failed.

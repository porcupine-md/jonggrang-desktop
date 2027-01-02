---
id: 01MB7W6P9ZRS6Y4MMR0NRK2GFB
kind: fact
title: 'Real-host Xvfb run: ⏎ on First run does nothing without a WM; scroll and click Open app'
about:
- design/previews/**
- app/src/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-realhost-check
  branch: main
created: 2027-01-01T05:40:15Z
---

Script: Xvfb :N 1440x900, nsh run --port, xdotool windowsize, scroll down 15 clicks at (720,600), click Open app at (935,708). Restart nsh run (kill by saved PID) after edits rather than clicking the reload pill.

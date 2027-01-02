---
id: 01MB8EM5MN0X4MZA31S2JYBM88
kind: gotcha
title: TranscriptCache misses lines inserted mid-screen when the screen's tail is unchanged
about:
- app/src/store/agentModel.ts
- app/src/screens/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a35
  task: model-picker-sync
  branch: main
created: 2027-01-01T11:02:11Z
---

It anchors on the last half (≤512 chars) of the previous text; if the footer/spinner is identical, lines added above it are never parsed. Real hosts change the spinner timer; mock fixtures that splice lines into V4_SCREENS must also change the last line (composer.entry appends ` · N`).

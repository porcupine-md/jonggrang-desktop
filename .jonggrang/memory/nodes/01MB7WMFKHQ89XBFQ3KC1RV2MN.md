---
id: 01MB7WMFKHQ89XBFQ3KC1RV2MN
kind: convention
title: 'parse_claude never emits harness notices as Status: the app shows only the last status item'
about:
- bridge/src/screen.rs
- app/src/screens/agent/model.ts
links: []
supersedes: []
by:
  agent: a34
  task: v4-transcript-real
  branch: main
created: 2027-01-01T05:47:47Z
---

shownItems keeps just the last Status and only while working, so a trailing '✘ Auto-update failed' Status would hide the spinner. Notices (⚠/✘ with ' · ' or /login) are dropped. onlyRaw([]) is false: an empty transcript is not 'unparsable'.

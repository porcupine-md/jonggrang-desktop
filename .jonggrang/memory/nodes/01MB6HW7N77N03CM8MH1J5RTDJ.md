---
id: 01MB6HW7N77N03CM8MH1J5RTDJ
kind: gotcha
title: Mock pairing declines only code 'bad' and expires 'old', which a user can't type
about:
- app/src/screens/machines/**
- app/src/store/mock.ts
links: []
supersedes: []
by:
  agent: a12
  task: machines-host-ui
  branch: main
created: 2026-12-31T17:20:32Z
---

Pairing cleans codes to 8 upper-case chars, so machines.entry.tsx wraps backend.pairWithProgress and swaps in bad/old from harness buttons (harness-deny-pair, harness-expire-pair). backend.failures does not affect pairWithProgress.

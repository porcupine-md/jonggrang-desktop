---
id: 01MB5ZHQEPNQN7GSCFA2GJ24KD
kind: convention
title: Screen tests can use a harness entry with a fake ShellApi that shows itemKey(current) in a testID
about:
- app/src/screens/**/*.test.tsx
- app/src/screens/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a7
  task: screen-machines-v2
  branch: main
created: 2026-12-31T12:00:14Z
---

app/src/screens/machines/machines.entry.tsx: setStore(MockBackend with latency/failures), fake shell.open sets a signal, harness buttons toggle layout and backend.failures. Assert navigation via texts('id:harness-current').

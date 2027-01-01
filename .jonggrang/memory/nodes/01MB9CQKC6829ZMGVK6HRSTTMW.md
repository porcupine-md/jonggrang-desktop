---
id: 01MB9CQKC6829ZMGVK6HRSTTMW
kind: gotcha
title: '0.53 conflict must beat the detail in error_kind: the host derives it from a coarse detail that is always an app kind'
about:
- app/ext/jonggrang-native/src/lib.rs
- app/src/ui/errors.ts
links: []
supersedes: []
by:
  agent: a35
  task: errors-053-passthrough
  branch: main
created: 2027-01-01T19:48:21Z
---

jg-mcp host_code() returns data.code=conflict when the fine jonggrang.code is failed/refused/not_found/bad_argument and the text says already exists / is leased by / is running / not released. Those details are all in APP_KINDS, so a detail-first lookup hides conflict. jonggrang-native error_kind checks code()==conflict before the detail.

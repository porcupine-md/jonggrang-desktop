---
id: 01MB75MDMFRR8C6XEMX0T3SMD9
kind: convention
title: SSH/local connection errors start with a [code]; read it with jg_bridge::stdio_code
about:
- bridge/**
- app/ext/jonggrang-native/**
- app/src/store/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a24
  task: stdio-transport
  branch: main
created: 2026-12-31T23:05:48Z
---

Codes: ssh_missing (Invalid), ssh_auth / ssh_host_key (NotPaired: FSM stops), unreachable (Unreachable), jonggrang_missing (Refused), jonggrang_old (VersionMismatch: Incompatible), exited (Closed: reconnect), unsupported (iOS/Android). The message keeps the stderr tail. UI should map ConnState NotPaired with an [ssh_*] reason to 'fix ssh', not 're-pair'.

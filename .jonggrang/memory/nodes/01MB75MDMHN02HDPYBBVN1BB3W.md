---
id: 01MB75MDMHN02HDPYBBVN1BB3W
kind: gotcha
title: Remote::pane_stream must not report an unsupported pane stream to the connection's health
about:
- bridge/src/tools.rs
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a24
  task: stdio-transport
  branch: main
created: 2026-12-31T23:05:48Z
---

VersionMismatch is a connection error to the FSM (-> Incompatible, terminal). Stdio has no pane stream, so reporting it would kill the connection when a pane opens. tools.rs now skips report_err when is_unsupported(e).

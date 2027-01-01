---
id: 01MB9C7WASCXG3DQRTWSD5QY3B
kind: gotcha
title: '0.53 pane_write refuses whitespace-only utf8 data: send base64'
about:
- app/ext/jonggrang-native/**
- bridge/src/terminal.rs
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a35
  task: app-053b
  branch: main
created: 2027-01-01T19:39:46Z
---

jg-mcp req_str trims before its emptiness check, so pane_write {data:"\r", encoding:utf8} fails '[bad_argument] missing required argument data'. Mocks never show it. jonggrang-native pane_write uses Remote::pane_write_bytes (base64). API_GAPS #51.

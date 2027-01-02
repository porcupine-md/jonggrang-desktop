---
id: 01MB9CK71W5BZ8TG19NTSS2X9T
kind: gotcha
title: 'Never send pane_write with encoding utf8: jg-mcp 0.53 trims it and refuses a lone "\r"/whitespace'
about:
- bridge/src/terminal.rs
- bridge/tests/**
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a35
  task: fix-053-leftovers
  branch: main
created: 2027-01-01T19:45:57Z
---

Remote::pane_write and pane_write_bytes both send base64. tests/fixtures/fake_operator.py (v053) mirrors the host bug: it refuses whitespace-only utf8 data and records {pane,data,encoding,text} with text decoded, so new write tests should assert on `text`.

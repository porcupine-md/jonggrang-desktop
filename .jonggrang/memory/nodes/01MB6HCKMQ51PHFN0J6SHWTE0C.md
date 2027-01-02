---
id: 01MB6HCKMQ51PHFN0J6SHWTE0C
kind: gotcha
title: Old-host errors for 0.48 tools start with 'unsupported:'; hide via isUnsupported(e) or store.supports(tool)
about:
- app/src/**
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a12
  task: native-api-0-48
  branch: main
created: 2026-12-31T17:12:00Z
---

Native tool_err maps jg_bridge::is_unsupported to an 'unsupported: ' prefix; the mock does the same when a name is removed from mock.tools. store.supports() is true until tool_names arrives.

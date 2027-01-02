---
id: 01MB95MTNJZKE7Z8T2J92A2TYD
kind: decision
title: Native tool_err [kind] = finer Error::Tool detail when the app knows it, else stable code() mapped
about:
- app/ext/jonggrang-native/src/**
- bridge/src/tools.rs
- app/src/ui/errors.ts
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-053
  branch: main
created: 2027-01-01T17:44:30Z
---

0.53 SDK: Error::code() is the stable data.code (not_found, invalid_args…) and `detail` the finer jonggrang.code (project_ambiguous, project_not_found, unknown_tool). app ui/errors.ts ERROR_CODES are the finer ones, so app/ext/jonggrang-native error_kind() prefers detail; maps invalid_args->bad_argument, busy->rate_limited, internal/not_running->failed, conflict->refused. is_unsupported checks detail==unknown_tool or code unsupported.

---
id: 01MB6JRB6JWSYPPBZW4RE63R3H
kind: gotcha
title: Host event kinds filters match whole dot segments, not string prefixes
about:
- bridge/**
- app/ext/**
- app/src/store/**
links: []
supersedes:
- 01MB6JFBAA1VF0ME115SJY733W
by:
  agent: a12
  task: confirms-seed
  branch: main
created: 2026-12-31T17:35:54Z
---

jg-mcp operator_events.rs Filter::wants is `kind == k || kind.starts_with(k + ".")`, for both events_wait and events_history. So kinds:["host.confirm"] matches neither host.confirm_pending nor host.confirm_resolved. Ask for exact kinds (bridge CONFIRM_KINDS). The app mock's nextEvents filters by plain string prefix, so mock tests won't catch this. Assert the request's kinds in a bridge test instead. SDK Operator::confirms is still a live broadcast of this connection's own calls, not a pending list.

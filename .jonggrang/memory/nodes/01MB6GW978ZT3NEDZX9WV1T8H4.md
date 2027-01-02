---
id: 01MB6GW978ZT3NEDZX9WV1T8H4
kind: decision
title: 'Bridge on SDK 0.48: grant, push events and pane stream go through Transport hooks that degrade on 0.47 hosts'
about:
- bridge/**
- app/ext/**
links: []
supersedes: []
by:
  agent: a12
  task: sdk-0-48-bridge
  branch: main
created: 2026-12-31T17:03:05Z
---

Transport::grant (None on 0.47 -> effective_mode), Transport::event_feed (None -> long-poll events_wait on the 2nd stream), Transport::pane_stream (VersionMismatch on 0.47 -> poll pane_read_with). New tools: use jg_bridge::is_unsupported(err) to hide a feature on old hosts. MockTransport: set_grant, set_push+push_event, pane_events.
